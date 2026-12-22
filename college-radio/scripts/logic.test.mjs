import assert from "node:assert";
import { scheduleState } from "../src/lib/schedule.ts";
import { validateRequest } from "../src/lib/requestValidation.ts";
const P = (id, day, start, end) => ({ id, name: id, rj: "x", day, start, end, description: "", hue: 1 });
const list = [P("a", 0, "08:00", "09:00"), P("night", 6, "23:00", "01:00"), P("b", 2, "10:00", "11:00")];
const at = iso => new Date(iso); const tz = "Asia/Kolkata";
// Mon 2026-12-07 08:30 IST = 03:00Z
assert.equal(scheduleState(list, at("2026-12-07T03:00:00Z"), tz).current?.id, "a");
assert.equal(scheduleState(list, at("2026-12-07T03:00:00Z"), tz).next?.id, "b");
// Sunday 23:30 IST: inside midnight-crossing show
assert.equal(scheduleState(list, at("2026-12-06T18:00:00Z"), tz).current?.id, "night");
// Mon 00:30 IST: still the Sunday show (crosses into Monday)
assert.equal(scheduleState(list, at("2026-12-06T19:00:00Z"), tz).current?.id, "night");
// Tuesday: no show, next is b
const tue = scheduleState(list, at("2026-12-08T03:00:00Z"), tz); assert.equal(tue.current, null); assert.equal(tue.next?.id, "b");
assert.equal(scheduleState([], new Date(), tz).current, null);
const bad = validateRequest({ title: "", artist: "A", email: "nope" }); assert(bad.errors.title && bad.errors.email);
const ok = validateRequest({ title: "<b>Song</b>", artist: " A\n", email: "listener@gmail.com", website: "" }); assert.equal(ok.value.title, "b Song /b"); assert(!ok.spam && !Object.keys(ok.errors).length);
assert(validateRequest({ title: "t", artist: "a", website: "x" }).spam);
assert(Object.keys(validateRequest({ title: "t", artist: "a" }).errors).length, "part 9: a request with neither email nor mobile is refused");
console.log("logic ok");
import { fmtDuration, programmes, shows, slugify, episodes } from "../src/lib/data.ts";
assert.equal(fmtDuration(65), "1:05"); assert.equal(fmtDuration(3725), "1:02:05");
assert(episodes.every(e => e.host && (!e.audioUrl || e.audioUrl.startsWith("/demo/"))), "only /demo/ audio allowed in sample data");
console.log("episodes ok");
