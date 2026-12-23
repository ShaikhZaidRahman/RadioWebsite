/**
 * Station identity (name, college, contact, address, About text) is read from NEXT_PUBLIC_* variables, documented in .env.example.
 * NEXT_PUBLIC_* values are baked into the browser bundle at BUILD time: rebuild after changing them.
 * The defaults below come from the iLEAD Radio design; the e-mail and address are confirmed by the owner. `placeholders` lists which fields still use a default, so a deploy can check it.
 */
export const IDENTITY_DEFAULTS = {
  name: "iLEAD Radio",                             // default from the design; set NEXT_PUBLIC_STATION_NAME to override
  collegeName: "iLEAD College, Kolkata",           // default from the design; set NEXT_PUBLIC_COLLEGE_NAME to override
  contactEmail: "onair@ilead.net.in",              // confirmed by the owner
  address: "113J, Matheswartala Road, near Axis Bank, Topsia, Kolkata, West Bengal 700046", // confirmed by the owner
} as const;

/**
 * Facts about the college, taken ONLY from its official website (fetched 21 Dec 2026, see HANDOFF Part 15 second attempt):
 *   https://ilead.net.in/ (home), https://ilead.net.in/about, https://ilead.net.in/contact-us/
 * A value that is not on those pages is not here. Each can be overridden with NEXT_PUBLIC_COLLEGE_*; a variable that is SET BUT EMPTY
 * hides that item (a variable that is not set at all keeps the official value). Approvals (AICTE, UGC) are left out on purpose: the home
 * page and the About page did not agree in the fetched text, so they are not claimed here.
 */
export const COLLEGE_DEFAULTS = {
  fullName: "iLEAD, Institute of Leadership, Entrepreneurship and Development", // the official About text begins "The Institute of Leadership, Entrepreneurship and Development (iLEAD) is ..." (re-read 21 Dec 2026)
  website: "https://ilead.net.in/",
  established: "2010",                       // About page: the Executive Director has been with iLEAD "since its inception in the year 2010" (re-read 21 Dec 2026)
  affiliation: "Maulana Abul Kalam Azad University of Technology (MAKAUT)", // About page: affiliated to that university
  phone: "+91 9163122222",                   // Contact page: admissions
  email: "contact@ilead.net.in",             // Contact page
  summary: "An institute in Kolkata offering undergraduate and postgraduate degree courses in media, management, design, technology, allied health, tourism and other professional studies.", // own words; the list of fields is the one on the official About page (re-read 21 Dec 2026)
  instagram: "https://www.instagram.com/ileadkolkata", facebook: "https://www.facebook.com/iLEADIndia",
  linkedin: "https://www.linkedin.com/company/ilead-institute-of-leadership-entrepreneurship-development", // links shown on the official home page
} as const;
export type CollegeFacts = { [K in keyof typeof COLLEGE_DEFAULTS]: string };

/** An http(s) address without credentials, or "". Used for every link taken from settings. */
export function webUrl(v: string | undefined): string {
  try { const u = new URL((v ?? "").trim()); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.toString() : ""; } catch { return ""; }
}
const looksLikeUrl = (v: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(v);
export function readCollege(env: Record<string, string | undefined>): CollegeFacts {
  const text = (k: string, d: string, max: number) => (env[k] === undefined ? d : clean(env[k], max));
  const link = (k: string, d: string) => (env[k] === undefined ? d : webUrl(env[k]));
  const phone = text("NEXT_PUBLIC_COLLEGE_PHONE", COLLEGE_DEFAULTS.phone, 30), email = text("NEXT_PUBLIC_COLLEGE_EMAIL", COLLEGE_DEFAULTS.email, 120);
  return {
    fullName: text("NEXT_PUBLIC_COLLEGE_FULL_NAME", COLLEGE_DEFAULTS.fullName, 160),
    website: link("NEXT_PUBLIC_COLLEGE_WEBSITE", COLLEGE_DEFAULTS.website),
    established: text("NEXT_PUBLIC_COLLEGE_ESTABLISHED", COLLEGE_DEFAULTS.established, 20),
    affiliation: text("NEXT_PUBLIC_COLLEGE_AFFILIATION", COLLEGE_DEFAULTS.affiliation, 160),
    phone: /^[+()\d][\d\s()+-]{5,28}$/.test(phone) ? phone : "",
    email: /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ? email : "",
    summary: text("NEXT_PUBLIC_COLLEGE_SUMMARY", COLLEGE_DEFAULTS.summary, 400),
    instagram: link("NEXT_PUBLIC_COLLEGE_INSTAGRAM_URL", COLLEGE_DEFAULTS.instagram), facebook: link("NEXT_PUBLIC_COLLEGE_FACEBOOK_URL", COLLEGE_DEFAULTS.facebook),
    linkedin: link("NEXT_PUBLIC_COLLEGE_LINKEDIN_URL", COLLEGE_DEFAULTS.linkedin),
  };
}

const DEFAULT_ABOUT = {
  vision: "An iLEAD where nobody gets through exam week alone, and every student gets a turn at the mic.",
  mission: "Share the fun of campus, talk openly about exam stress and help each other find a way through.",
  involved: "Love talking, music or fixing cables? Audition as an RJ, producer or sound engineer. Write to us.",
};

/** One line of plain text: control characters and runs of whitespace become one space, then cut to `max`. Blank = use the default. */
const clean = (v: string | undefined, max: number): string => (v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export type Identity = {
  name: string; collegeName: string; contactEmail: string; address: string; tagline: string; aboutWho: string; heroText: string;
  about: typeof DEFAULT_ABOUT; placeholders: string[];
};

export function readIdentity(env: Record<string, string | undefined>): Identity {
  const pick = (key: string, field: keyof typeof IDENTITY_DEFAULTS, max: number) => { const v = clean(env[key], max); return { value: v || IDENTITY_DEFAULTS[field], placeholder: !v }; };
  const name = pick("NEXT_PUBLIC_STATION_NAME", "name", 60), college = pick("NEXT_PUBLIC_COLLEGE_NAME", "collegeName", 120);
  const email = pick("NEXT_PUBLIC_CONTACT_EMAIL", "contactEmail", 120), address = pick("NEXT_PUBLIC_STATION_ADDRESS", "address", 200);
  // The address must be plain text. A web address in that setting (it has happened) is never shown as an address: the confirmed default is used and the setting is listed in `placeholders`.
  if (!address.placeholder && looksLikeUrl(address.value)) { address.value = IDENTITY_DEFAULTS.address; address.placeholder = true; }
  const about = clean(env.NEXT_PUBLIC_ABOUT_TEXT, 600);
  // an e-mail value that is not shaped like an address is ignored (the placeholder shows instead) rather than printed as contact information
  const emailOk = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email.value);
  const contactEmail = emailOk ? email.value : IDENTITY_DEFAULTS.contactEmail;
  const placeholders = [name.placeholder && "NEXT_PUBLIC_STATION_NAME", college.placeholder && "NEXT_PUBLIC_COLLEGE_NAME", (email.placeholder || !emailOk) && "NEXT_PUBLIC_CONTACT_EMAIL", address.placeholder && "NEXT_PUBLIC_STATION_ADDRESS", !about && "NEXT_PUBLIC_ABOUT_TEXT"].filter(Boolean) as string[];
  return {
    name: name.value, collegeName: college.value, contactEmail, address: address.value,
    tagline: clean(env.NEXT_PUBLIC_TAGLINE, 120) || "Voices from the quad. Live, loud and student-run.",
    aboutWho: about || `${name.value} is the internet radio station of ${college.value}, run by students.`,
    heroText: `Music, campus news and conversations from the students of ${college.value}, streaming all day.`,
    about: DEFAULT_ABOUT, placeholders,
  };
}

// NEXT_PUBLIC_* must be written out literally for Next.js to put them in the browser bundle.
const identity = readIdentity({
  NEXT_PUBLIC_STATION_NAME: process.env.NEXT_PUBLIC_STATION_NAME, NEXT_PUBLIC_COLLEGE_NAME: process.env.NEXT_PUBLIC_COLLEGE_NAME,
  NEXT_PUBLIC_CONTACT_EMAIL: process.env.NEXT_PUBLIC_CONTACT_EMAIL, NEXT_PUBLIC_STATION_ADDRESS: process.env.NEXT_PUBLIC_STATION_ADDRESS,
  NEXT_PUBLIC_ABOUT_TEXT: process.env.NEXT_PUBLIC_ABOUT_TEXT, NEXT_PUBLIC_TAGLINE: process.env.NEXT_PUBLIC_TAGLINE,
});

export const config = {
  streamUrl: process.env.NEXT_PUBLIC_RADIO_STREAM_URL || "http://localhost:8000/listen/college_radio/radio.mp3",
  hlsUrl: (process.env.NEXT_PUBLIC_RADIO_HLS_URL || "").trim(),
  baseUrl: (process.env.NEXT_PUBLIC_AZURACAST_BASE_URL || "").replace(/\/$/, ""),
  stationId: process.env.NEXT_PUBLIC_AZURACAST_STATION_ID || "",
  timezone: process.env.NEXT_PUBLIC_STATION_TIMEZONE || "Asia/Kolkata",
  name: identity.name,
  college: readCollege({
    NEXT_PUBLIC_COLLEGE_FULL_NAME: process.env.NEXT_PUBLIC_COLLEGE_FULL_NAME, NEXT_PUBLIC_COLLEGE_WEBSITE: process.env.NEXT_PUBLIC_COLLEGE_WEBSITE,
    NEXT_PUBLIC_COLLEGE_ESTABLISHED: process.env.NEXT_PUBLIC_COLLEGE_ESTABLISHED, NEXT_PUBLIC_COLLEGE_AFFILIATION: process.env.NEXT_PUBLIC_COLLEGE_AFFILIATION,
    NEXT_PUBLIC_COLLEGE_PHONE: process.env.NEXT_PUBLIC_COLLEGE_PHONE, NEXT_PUBLIC_COLLEGE_EMAIL: process.env.NEXT_PUBLIC_COLLEGE_EMAIL,
    NEXT_PUBLIC_COLLEGE_SUMMARY: process.env.NEXT_PUBLIC_COLLEGE_SUMMARY,
    NEXT_PUBLIC_COLLEGE_INSTAGRAM_URL: process.env.NEXT_PUBLIC_COLLEGE_INSTAGRAM_URL, NEXT_PUBLIC_COLLEGE_FACEBOOK_URL: process.env.NEXT_PUBLIC_COLLEGE_FACEBOOK_URL,
    NEXT_PUBLIC_COLLEGE_LINKEDIN_URL: process.env.NEXT_PUBLIC_COLLEGE_LINKEDIN_URL,
  }),
  // The station's own social links (the college's are in `college`). The YouTube address is the one in the iLEAD Radio design (added at the owner's request).
  social: {
    instagram: process.env.NEXT_PUBLIC_STATION_INSTAGRAM_URL === undefined ? "https://www.instagram.com/ilead.onair/" : webUrl(process.env.NEXT_PUBLIC_STATION_INSTAGRAM_URL),
    youtube: process.env.NEXT_PUBLIC_STATION_YOUTUBE_URL === undefined ? "https://www.youtube.com/@iLEADOn-AirStudio/shorts" : webUrl(process.env.NEXT_PUBLIC_STATION_YOUTUBE_URL),
  },
  collegeName: identity.collegeName,
  contactEmail: identity.contactEmail,
  address: identity.address,
  tagline: identity.tagline,
  aboutWho: identity.aboutWho,
  heroText: identity.heroText,
  about: identity.about,
  placeholders: identity.placeholders,
};
