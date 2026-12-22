# Test harness ONLY (the __PLACEHOLDERS__ are filled in by scripts/routing.ts, because %include cannot interpolate) (run by `CR_HARNESS=azuracast npm run test:routing`).
# Loads AzuraCast 0.23.7's REAL common runtime (azuracast.liq + utilities.liq + crossfade.liq,
# fetched from GitHub at test time) and rebuilds the order in which ConfigWriter.php (0.23.7) emits things:
#   playlists/live -> azuracast.add_fallback -> [custom_config = "pre_broadcast" section: cr-routing.liq] -> outputs.
# It is NOT a full generated station config and does not run AzuraCast's PHP, Icecast build or Docker image.
%include "__CR_AZ_RUNTIME__/azuracast.liq"
settings.init.allow_root := true
d = environment.get("CR_TEST_DIR")
settings.azuracast.fallback_path := "#{d}/fallback.wav"
fallback_pl = single("#{d}/fallback.wav")
live = input.harbor("live", port=8098, password="live", buffer=0.5, max=2.)
sched = switch(track_sensitive=false, [({file.exists("#{d}/sched.on")}, single("#{d}/sched.wav"))])
radio = fallback(track_sensitive=false, [live, sched, fallback_pl])
radio = azuracast.add_fallback(radio)
radio = azuracast.handle_jingle_mode(radio)

# ---- custom_config (pre_broadcast): contents of cr-routing.liq, then: ----
%include "__CR_ROUTING__"
%include "__CR_EMERGENCY__"
radio = cr_route("web", radio)

# ---- outputs, shaped like ConfigWriter::getOutputString (ffmpeg encoder, id local_N) ----
enc = %ffmpeg(format="mp3", %audio(codec="libmp3lame", ac=2, ar=44100, b="128k"))
output.icecast(enc, id="local_1", host="127.0.0.1", port=8097, password="testpw", mount="web", public=false, radio)
# ---- PA output, as documented in docs/LIQUIDSOAP.md ----
output.icecast(enc, id="cr_pa", host="127.0.0.1", port=8097, password="testpw", mount="pa", public=false, cr_emergency_wrap(mksafe(cr_route("pa", blank()))))
