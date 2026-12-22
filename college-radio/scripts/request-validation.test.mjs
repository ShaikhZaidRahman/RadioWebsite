// B1: song-request contact rules (email, Indian mobile). Run: node --experimental-strip-types scripts/request-validation.test.mjs
import assert from "node:assert";
import { validateRequest } from "../src/lib/requestValidation.ts";
const base = { title: "Song", artist: "Artist" };
const v = (extra) => validateRequest({ ...base, ...extra });
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
for (const e of ["test@test.com", "abc@abc.com", "a@a.a", "x@example.com", "x@example.org", "x@example.net", "asdf@asdf.com", "qwerty@mailinator.com", "aaaaa@gmail.com", "a..b@gmail.com", "a b@gmail.com", "name@gmail", "name@gmail.c", "x".repeat(70) + "@gmail.com", ".a@gmail.com", "asdfgh@gmail.com"])
  ok(v({ email: e }).errors.email, `refused email ${e}`);
for (const e of ["student@gmail.com", "first.last+radio@college.edu.in", "riya_s@outlook.com"]) { const r = v({ email: e }); ok(!r.errors.email && r.value.contact === e, `accepted email ${e}`); }
for (const m of ["0000000000", "9999999999", "1234567890", "9876543210", "5123456789", "98301 4726", "983014726500", "abcdefghij", "9830147265x", "9898989898", "9830198301"])
  ok(v({ mobile: m }).errors.mobile, `refused mobile ${m}`);
for (const m of ["9830147265", "+91 98301-47265", "919830147265", "09830147265", "98301 47265"]) { const r = v({ mobile: m }); ok(!r.errors.mobile && r.value.contact === "9830147265", `accepted mobile ${m}`); }
ok(v({}).errors.email, "one of email or mobile is required");
ok(v({ email: "student@gmail.com", mobile: "98301 47265" }).value.contact === "student@gmail.com / 9830147265", "both: one contact string on the wire");
ok(v({ email: "bad", mobile: "9830147265" }).errors.email, "a bad email is refused even when the mobile is fine");
console.log(`request validation: ${n} checks passed`);
