// Station identity config. Run: npm run test:config   (add --list to print which identity variables are still on a placeholder)
import { readIdentity, IDENTITY_DEFAULTS, readCollege, COLLEGE_DEFAULTS, webUrl } from "../src/lib/config.ts";
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { if (ok) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); } };

if (process.argv.includes("--list")) {
  const { config } = await import("../src/lib/config.ts");
  console.log(config.placeholders.length ? `still placeholders: ${config.placeholders.join(", ")}` : "no placeholders left");
  process.exit(0);
}

const d = readIdentity({});
check("empty env: every identity field is the placeholder default", d.name === IDENTITY_DEFAULTS.name && d.collegeName === IDENTITY_DEFAULTS.collegeName && d.contactEmail === IDENTITY_DEFAULTS.contactEmail && d.address === IDENTITY_DEFAULTS.address);
check("empty env: all five variables reported as placeholders", d.placeholders.length === 5, d.placeholders.join());
check("the default e-mail is the owner's (onair@ilead.net.in)", d.contactEmail === "onair@ilead.net.in");

const set = readIdentity({ NEXT_PUBLIC_STATION_NAME: "Test FM", NEXT_PUBLIC_COLLEGE_NAME: "Test College", NEXT_PUBLIC_CONTACT_EMAIL: "hello@test.example", NEXT_PUBLIC_STATION_ADDRESS: "1 Test Lane", NEXT_PUBLIC_ABOUT_TEXT: "We are Test FM." });
check("values from the environment are used", set.name === "Test FM" && set.collegeName === "Test College" && set.contactEmail === "hello@test.example" && set.address === "1 Test Lane");
check("About text from the environment replaces 'Who we are'", set.aboutWho === "We are Test FM.");
check("hero text uses the college name", /students of Test College,/.test(set.heroText));
check("nothing left as a placeholder when all five are set", set.placeholders.length === 0, set.placeholders.join());
check("default 'Who we are' is built from the name and college", /^Test FM is the internet radio station of Test College/.test(readIdentity({ NEXT_PUBLIC_STATION_NAME: "Test FM", NEXT_PUBLIC_COLLEGE_NAME: "Test College" }).aboutWho));

const ws = readIdentity({ NEXT_PUBLIC_STATION_NAME: "  Test \n\t FM \u0000\u0007 " });
check("whitespace and control characters collapse to one space", ws.name === "Test FM", JSON.stringify(ws.name));
check("blank (spaces only) counts as unset", readIdentity({ NEXT_PUBLIC_STATION_NAME: "   " }).name === IDENTITY_DEFAULTS.name);
check("length caps: name 60, college 120, address 200, About 600", readIdentity({ NEXT_PUBLIC_STATION_NAME: "a".repeat(500) }).name.length === 60 && readIdentity({ NEXT_PUBLIC_COLLEGE_NAME: "a".repeat(500) }).collegeName.length === 120 && readIdentity({ NEXT_PUBLIC_STATION_ADDRESS: "a".repeat(500) }).address.length === 200 && readIdentity({ NEXT_PUBLIC_ABOUT_TEXT: "a".repeat(2000) }).aboutWho.length === 600);
for (const bad of ["not an email", "a@b", "a b@c.d", "<x@y.z>", "x@y.z\nBcc: v@w.z"]) {
  const r = readIdentity({ NEXT_PUBLIC_CONTACT_EMAIL: bad });
  check(`bad e-mail ${JSON.stringify(bad)} falls back to the placeholder and is reported`, r.contactEmail === IDENTITY_DEFAULTS.contactEmail && r.placeholders.includes("NEXT_PUBLIC_CONTACT_EMAIL"), r.contactEmail);
}
check("markup in a value stays plain text (the components render it as text, React escapes it)", readIdentity({ NEXT_PUBLIC_STATION_NAME: "<b>x</b>" }).name === "<b>x</b>");
check("tagline default and override", readIdentity({}).tagline.startsWith("Voices from the quad") && readIdentity({ NEXT_PUBLIC_TAGLINE: "Hi" }).tagline === "Hi");


// ---- Part 15: address must be plain text; college facts (official-site values, hidden when set empty) ----
for (const bad of ["http://localhost:8000/listen/college_radio", "https://ilead.net.in/contact-us/", "HTTPS://x.example"]) {
  const r = readIdentity({ NEXT_PUBLIC_STATION_ADDRESS: bad });
  check(`address that is a web address (${bad.slice(0, 24)}) is not shown as an address; the confirmed default is used and reported`, r.address === IDENTITY_DEFAULTS.address && r.placeholders.includes("NEXT_PUBLIC_STATION_ADDRESS"), r.address);
}
check("a plain-text address that merely contains 'http' later is kept", readIdentity({ NEXT_PUBLIC_STATION_ADDRESS: "Room 4, see http-street 5" }).address === "Room 4, see http-street 5");
const c0 = readCollege({});
check("college facts: nothing set gives the official-site values", c0.website === "https://ilead.net.in/" && c0.established === "2010" && c0.phone === "+91 9163122222" && c0.email === "contact@ilead.net.in" && /MAKAUT/.test(c0.affiliation) && /^iLEAD, Institute of Leadership/.test(c0.fullName));
check("college facts: every default is non-empty and every link is https", Object.entries(COLLEGE_DEFAULTS).every(([, v]) => v.length > 0) && [c0.website, c0.instagram, c0.facebook, c0.linkedin].every((u) => u.startsWith("https://")));
const c1 = readCollege({ NEXT_PUBLIC_COLLEGE_PHONE: "", NEXT_PUBLIC_COLLEGE_EMAIL: "", NEXT_PUBLIC_COLLEGE_WEBSITE: "", NEXT_PUBLIC_COLLEGE_ESTABLISHED: "", NEXT_PUBLIC_COLLEGE_AFFILIATION: "", NEXT_PUBLIC_COLLEGE_SUMMARY: "", NEXT_PUBLIC_COLLEGE_FULL_NAME: "", NEXT_PUBLIC_COLLEGE_INSTAGRAM_URL: "", NEXT_PUBLIC_COLLEGE_FACEBOOK_URL: "", NEXT_PUBLIC_COLLEGE_YOUTUBE_URL: "", NEXT_PUBLIC_COLLEGE_LINKEDIN_URL: "" });
check("college facts: a variable set but empty hides that item (no placeholder text)", Object.values(c1).every((v) => v === ""), JSON.stringify(c1));
const c2 = readCollege({ NEXT_PUBLIC_COLLEGE_PHONE: "+91 1234567890", NEXT_PUBLIC_COLLEGE_EMAIL: "a@b.example", NEXT_PUBLIC_COLLEGE_WEBSITE: "https://college.example/", NEXT_PUBLIC_COLLEGE_ESTABLISHED: "1999" });
check("college facts: values from the environment replace the official ones", c2.phone === "+91 1234567890" && c2.email === "a@b.example" && c2.website === "https://college.example/" && c2.established === "1999");
const c3 = readCollege({ NEXT_PUBLIC_COLLEGE_PHONE: "call me <b>", NEXT_PUBLIC_COLLEGE_EMAIL: "not an email", NEXT_PUBLIC_COLLEGE_WEBSITE: "javascript:alert(1)", NEXT_PUBLIC_COLLEGE_INSTAGRAM_URL: "https://u:p@instagram.com/x", NEXT_PUBLIC_COLLEGE_YOUTUBE_URL: "ftp://x.example" });
check("college facts: a bad phone, e-mail or link is dropped (not shown, not replaced by a default)", c3.phone === "" && c3.email === "" && c3.website === "" && c3.instagram === "" && !("youtube" in c3), JSON.stringify(c3));
check("webUrl: only http(s) without credentials", webUrl("https://a.example/x") === "https://a.example/x" && webUrl("data:text/html,x") === "" && webUrl(undefined) === "" && webUrl("https://u@a.example") === "");

console.log(`config: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
