# Test harness ONLY: stand-in for AzuraCast's composed source.
settings.init.allow_root := true
%include "cr-routing.liq"
%include "cr-emergency.liq"
d = environment.get("CR_TEST_DIR")
fallback_pl = single("#{d}/fallback.wav")
live = input.harbor("live", port=8098, password="live", buffer=0.5, max=2.)
sched = switch(track_sensitive=false, [({file.exists("#{d}/sched.on")}, single("#{d}/sched.wav"))])
base = fallback(track_sensitive=false, [live, sched, fallback_pl])
def cr_test_out(mount, s) = output.icecast(%mp3, host="127.0.0.1", port=8097, password="testpw", mount=mount, s) end
cr_test_out("web", mksafe(cr_route("web", base)))
cr_test_out("pa", cr_emergency_wrap(mksafe(cr_route("pa", blank()))))
