# CR announcement routing. Verified on Liquidsoap 2.4.5 (the version bundled with AzuraCast 0.23.7).
# 2.2.x -> 2.4.x changes made here: source.on_metadata now requires `synchronous=`; top-level names that shadow stdlib
# (out, path) renamed. Paste into AzuraCast's custom-config section "pre_broadcast" (see docs/LIQUIDSOAP.md).
# Variables below can be replaced by literals if the environment is not passed through to Liquidsoap.
# Result per output: forced > normal (ducks) > base. Base must be live > scheduled > fallback.
# Part 15 task 6: while a NORMAL announcement is queued or playing for an output, the music (base) of THAT output is lowered to
# CR_DUCK_LEVEL_PERCENT (default 5 = about -26 dB), falling over CR_DUCK_FADE_DOWN_SEC (default 1) BEFORE the clip starts (the clip is
# held back by the same time) and rising over CR_DUCK_FADE_UP_SEC (default 2) AFTER it ended. Values outside the ranges below are ignored
# (defaults used). The Control Room also sends its own values with every /announce (duck=, down=, up=); invalid ones are ignored too.
cr_token = environment.get(default="", "CR_CONTROL_TOKEN")
cr_dir = environment.get(default="", "CR_AUDIO_DIR")
cr_port = int_of_string(default=8099, environment.get(default="8099", "CR_CONTROL_PORT"))

# Ranges: level 1..50 percent, fade down 0.2..10 s, fade up 0.2..15 s (same as src/lib/duck.ts).
def cr_setting(name, d, lo, hi) =
  v = float_of_string(default=-1., environment.get(default="", name))
  if v < lo or v > hi then d else v end
end
cr_duck_p = ref(cr_setting("CR_DUCK_LEVEL_PERCENT", 5., 1., 50.) / 100.)
cr_duck_down = ref(cr_setting("CR_DUCK_FADE_DOWN_SEC", 1., 0.2, 10.))
cr_duck_up = ref(cr_setting("CR_DUCK_FADE_UP_SEC", 2., 0.2, 15.))

cr_state = ref([])
cr_owner = ref([])
def cr_get(k) = list.assoc(default="unknown", k, cr_state()) end
def cr_set(k, v) = cr_state := list.add((k, v), list.assoc.remove(k, cr_state())) end

def cr_queue(dest, name) =
  q = request.queue(id="cr_#{name}_#{dest}", interactive=false, prefetch=1)
  q.on_metadata(synchronous=true, fun(m) -> if m["cr_item"] != "" then cr_set("#{m['cr_item']}:#{dest}", "playing") end)
  def check() =
    c = q.current()
    m = if null.defined(c) then request.metadata(null.get(c)) else [] end
    cur = m["cr_item"]
    list.iter(fun(e) -> begin
      let (k, v) = e
      if v == "playing" and string.contains(substring=":#{dest}", k) and k != "#{cur}:#{dest}" then
        # only the queue that held the item may complete it
        if list.assoc(default="", k, cr_owner()) == name then cr_set(k, "completed") end
      end
    end, cr_state())
  end
  (q, check)
end

cr_queues = ref([])
# Music gain of one output, moved in small steps (every 0.05 s) towards the target: linear in amplitude, so the fall to 5 percent takes
# exactly cr_duck_down seconds and the return exactly cr_duck_up seconds. Target = lowered while any NORMAL item for this output is
# queued or playing; forced items replace the music completely and are not ducked for.
def cr_route(dest, base) =
  let (n, check_n) = cr_queue(dest, "normal")
  let (f, check_f) = cr_queue(dest, "forced")
  cr_queues := list.add(("normal:#{dest}", n), list.add(("forced:#{dest}", f), cr_queues()))
  thread.run(every=0.2, fun() -> begin check_n() check_f() end)
  gain = ref(1.)
  def want_low() =
    list.exists(fun(e) -> begin
      let (k, v) = e
      string.contains(substring=":#{dest}", k) and (v == "queued" or v == "playing") and list.assoc(default="", k, cr_owner()) == "normal"
    end, cr_state())
  end
  thread.run(every=0.05, fun() -> begin
    p = cr_duck_p()
    step = 0.05 * (1. - p)
    if want_low() then
      if gain() > p then gain := max(p, gain() - step / cr_duck_down()) end
    else
      if gain() < 1. then gain := min(1., gain() + step / cr_duck_up()) end
    end
  end)
  ducked = add(normalize=false, [amplify(fun() -> gain(), base), n])
  fallback(id="cr_out_#{dest}", track_sensitive=false, [f, ducked])
end

# --- control-port hardening (finding 4). Best effort inside Liquidsoap; the real control is the network (docs/LIQUIDSOAP.md) ---
# Liquidsoap 2.4.5 gives a harbor handler no client address (req has body, data, headers, http_version, method, path, query),
# so the script cannot filter by source IP or keep a per-client counter: failures are counted globally.
cr_fail_max = int_of_string(default=20, environment.get(default="20", "CR_AUTH_FAIL_MAX"))    # 0 turns the limit off
cr_fail_window = float_of_string(default=60., environment.get(default="60", "CR_AUTH_WINDOW_SEC"))   # seconds in which failures are counted
cr_fail_lock = float_of_string(default=30., environment.get(default="30", "CR_AUTH_LOCK_SEC"))       # seconds all requests get 429 once the limit is hit (fail closed)
cr_fails = ref([])
cr_locked_until = ref(0.)

# Compare without stopping at the first difference: the loop always runs over the whole EXPECTED token (the length of the
# supplied value cannot lengthen it) and sums the byte differences. Liquidsoap has no bitwise operators, so no XOR.
# Best effort only: this is interpreted code, a timing-proof guarantee is not claimed.
def cr_same(given, expected) =
  lg = string.length(given)
  le = string.length(expected)
  diff = ref(if lg > le then lg - le else le - lg end)
  list.iter(fun(i) -> begin
    a = if i < lg then string.nth(given, i) else 0 end
    b = string.nth(expected, i)
    diff := diff() + (if a > b then a - b else b - a end)
  end, list.init(le, fun(i) -> i))
  diff() == 0
end

def cr_note_failure() =
  now = time()
  cr_fails := list.add(now, list.filter(fun(t) -> now - t < cr_fail_window, cr_fails()))
  if cr_fail_max > 0 and list.length(cr_fails()) >= cr_fail_max then
    cr_locked_until := now + cr_fail_lock
    cr_fails := []
  end
end
def cr_locked() = cr_fail_max > 0 and time() < cr_locked_until() end

# Session 39: Liquidsoap's HTTP server closes the connection after every reply but does not say so. A client that keeps
# connections open (Node's fetch, which the Control Room and its tests use) then sometimes sends its next request on a socket
# that is already closed and gets ECONNRESET; fetch retries a GET itself but never a POST, so an emergency start could fail at
# random (about 1 in 100 back-to-back requests, 1 in 3 on one reused socket). Saying "close" makes clients open a new connection.
def cr_reply(res, code, text) =
  res.status_code(code)
  res.header("Connection", "close")
  res.data(text)
end
def cr_authorized(req) =
  given = list.assoc(default="", "x-cr-token", list.map(fun(h) -> (string.case(lower=true, fst(h)), snd(h)), req.headers))
  good = string.length(cr_token) >= 16 and cr_same(given, cr_token)
  if not good then cr_note_failure() end
  good
end

def cr_announce(req, res) =
  def arg(k) = list.assoc(default="", k, req.query) end
  item = arg("item")
  name = arg("file")
  priority = arg("priority")
  outs = if arg("dest") == "BOTH" then ["web", "pa"] elsif arg("dest") == "WEB_ONLY" then ["web"] elsif arg("dest") == "PA_ONLY" then ["pa"] else [] end
  fpath = "#{cr_dir}/#{name}"
  if cr_locked() then cr_reply(res, 429, "too many failed attempts")
  elsif not cr_authorized(req) then cr_reply(res, 401, "unauthorized")
  elsif not r/^[0-9]+$/.test(item) or not r/^[a-f0-9-]{36}\.(mp3|wav|ogg)$/.test(name) or outs == [] or (priority != "normal" and priority != "forced") then cr_reply(res, 400, "bad request")
  elsif cr_dir == "" or not file.exists(fpath) then cr_reply(res, 404, "audio file not found")
  elsif list.exists(fun(o) -> cr_get("#{item}:#{o}") != "unknown", outs) then cr_reply(res, 200, "duplicate ignored")
  else
    # Optional per-request settings from the Control Room; anything out of range is ignored (the current values stay).
    def qnum(k, cur, lo, hi) = v = float_of_string(default=-1., arg(k)) if v < lo or v > hi then cur else v end end
    cr_duck_p := qnum("duck", cr_duck_p() * 100., 1., 50.) / 100.
    cr_duck_down := qnum("down", cr_duck_down(), 0.2, 10.)
    cr_duck_up := qnum("up", cr_duck_up(), 0.2, 15.)
    # A normal item is held back by the fade-down time so the music is already low when the clip becomes audible. Forced: at once.
    lead = if priority == "normal" then cr_duck_down() else 0. end
    list.iter(fun(o) -> begin
      k = "#{item}:#{o}"
      cr_set(k, "queued")
      cr_owner := list.add((k, priority), cr_owner())
      q = list.assoc("#{priority}:#{o}", cr_queues())
      if lead > 0. then thread.run(delay=lead, fun() -> q.push(request.create("annotate:cr_item=\"#{item}\":#{fpath}")))
      else q.push(request.create("annotate:cr_item=\"#{item}\":#{fpath}")) end
    end, outs)
    cr_reply(res, 200, "queued")
  end
end

# Reply: "<web state> <pa state>", each unknown|queued|playing|completed
def cr_status(req, res) =
  item = list.assoc(default="", "item", req.query)
  if cr_locked() then cr_reply(res, 429, "too many failed attempts")
  elsif not cr_authorized(req) then cr_reply(res, 401, "unauthorized")
  else cr_reply(res, 200, "#{cr_get(item ^ ':web')} #{cr_get(item ^ ':pa')}")
  end
end

harbor.http.register(port=cr_port, method="POST", "/announce", cr_announce)
harbor.http.register(port=cr_port, method="GET", "/status", cr_status)
