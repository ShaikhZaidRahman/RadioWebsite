# CR emergency output: a SEPARATE path that puts one pre-chosen emergency clip on the PA only (never on the web stream).
# Verified on Liquidsoap 2.4.5 with the test harness only (docs/EMERGENCY_OUTPUT.md); NOT tried on real PA equipment.
# Include AFTER cr-routing.liq (it uses that file's token comparison, failure lock and reply helper) and wrap the PA source:
#   pa_out = cr_emergency_wrap(mksafe(cr_route("pa", blank())))
# What makes it separate:
#   - its own switch (CR_EMERGENCY_ENABLED=1; anything else leaves the path OFF and every call answers 503),
#   - its own token (CR_EMERGENCY_TOKEN, at least 16 characters, must differ from CR_CONTROL_TOKEN: the announcement token cannot start it),
#   - its own queue and its own routes (/emergency/start, /emergency/stop, /emergency/status); nothing here touches the announcement queues or the web output.
# While the clip plays it replaces whatever the PA carries (normal, forced, live, music). When it ends or is stopped the PA returns by itself.
em_token = environment.get(default="", "CR_EMERGENCY_TOKEN")
em_on = environment.get(default="", "CR_EMERGENCY_ENABLED") == "1" and string.length(em_token) >= 16 and em_token != cr_token
em_event = ref("")
em_q = request.queue(id="cr_emergency", interactive=false, prefetch=1)

def cr_emergency_wrap(pa) =
  em_src = (em_q : source(audio=pcm(stereo)))
  fallback(id="cr_emergency_pa", track_sensitive=false, [em_src, pa])
end

# idle -> queued (accepted) -> playing (the engine started the clip) -> idle (finished, stopped, or never started within 10 s)
em_state = ref("idle")
em_since = ref(0.)
em_q.on_metadata(synchronous=true, fun(m) -> if m["cr_emergency"] != "" then em_state := "playing" end)
thread.run(every=0.2, fun() -> begin
  if em_state() == "playing" and not null.defined(em_q.current()) and em_q.length() == 0 then em_state := "idle" end
  if em_state() == "queued" and time() - em_since() > 10. then em_state := "idle" end
end)
def em_playing() = em_state() != "idle" end

def em_authorized(req) =
  given = list.assoc(default="", "x-cr-emergency-token", list.map(fun(h) -> (string.case(lower=true, fst(h)), snd(h)), req.headers))
  good = em_on and cr_same(given, em_token)
  if not good then cr_note_failure() end
  good
end

def em_gate(req, res, f) =
  if not em_on then cr_reply(res, 503, "emergency output is off")
  elsif cr_locked() then cr_reply(res, 429, "too many failed attempts")
  elsif not em_authorized(req) then cr_reply(res, 401, "unauthorized")
  else f() end
end

def em_start(req, res) =
  def arg(k) = list.assoc(default="", k, req.query) end
  event = arg("event")
  name = arg("file")
  fpath = "#{cr_dir}/#{name}"
  em_gate(req, res, fun() ->
    if not r/^[0-9]+$/.test(event) or not r/^[a-f0-9-]{36}\.(mp3|wav|ogg)$/.test(name) then cr_reply(res, 400, "bad request")
    elsif cr_dir == "" or not file.exists(fpath) then cr_reply(res, 404, "audio file not found")
    elsif em_playing() then cr_reply(res, 200, "already active #{em_event()}")
    else
      em_event := event
      em_state := "queued"
      em_since := time()
      em_q.push(request.create("annotate:cr_emergency=\"#{event}\":#{fpath}"))
      cr_reply(res, 200, "started")
    end)
end

def em_stop(req, res) =
  em_gate(req, res, fun() -> begin
    em_q.set_queue([])
    if null.defined(em_q.current()) then em_q.skip() end
    em_state := "idle"
    cr_reply(res, 200, "stopped")
  end)
end

# Reply: "idle", "queued <event>" or "playing <event>"
def em_status(req, res) =
  em_gate(req, res, fun() -> cr_reply(res, 200, if em_playing() then "#{em_state()} #{em_event()}" else "idle" end))
end

harbor.http.register(port=cr_port, method="POST", "/emergency/start", em_start)
harbor.http.register(port=cr_port, method="POST", "/emergency/stop", em_stop)
harbor.http.register(port=cr_port, method="GET", "/emergency/status", em_status)
