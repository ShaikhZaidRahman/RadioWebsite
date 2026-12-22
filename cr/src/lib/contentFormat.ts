// Text formats used by the website content fields. One parser, used both to VALIDATE what operators type and to build the
// structured data the public website reads, so what is accepted on write is always readable.
export type Slot = { day: number; start: string; end: string };
export type Social = { label: string; href: string };
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "Mon-Fri 08:00-09:00; Sat 21:00-23:00" -> slots. Day ranges may wrap (Sat-Mon). Returns an error text instead of throwing. */
export function parseSlots(text: string): { slots: Slot[]; error?: string } {
  const slots: Slot[] = [];
  const t = text.trim();
  if (!t) return { slots };
  for (const part of t.split(";").map((s) => s.trim()).filter(Boolean)) {
    const m = /^([A-Za-z]{3})(?:\s*-\s*([A-Za-z]{3}))?\s+(\d\d:\d\d)\s*-\s*(\d\d:\d\d)$/.exec(part);
    if (!m) return { slots, error: `Cannot read "${part.slice(0, 40)}". Use e.g. "Mon-Fri 08:00-09:00; Sat 21:00-23:00"` };
    const a = DAYS.indexOf(m[1].toLowerCase()), b = m[2] ? DAYS.indexOf(m[2].toLowerCase()) : a;
    if (a < 0 || b < 0) return { slots, error: `Unknown day in "${part.slice(0, 40)}" (use Mon Tue Wed Thu Fri Sat Sun)` };
    if (!HHMM.test(m[3]) || !HHMM.test(m[4])) return { slots, error: `Times must be 24-hour HH:MM in "${part.slice(0, 40)}"` };
    if (m[3] === m[4]) return { slots, error: `Start and end are the same in "${part.slice(0, 40)}"` };
    for (let d = a, n = 0; n < 7; d = (d + 1) % 7, n++) { slots.push({ day: d, start: m[3], end: m[4] }); if (d === b) break; }
    if (slots.length > 70) return { slots, error: "Too many time slots" };
  }
  return { slots };
}

/** "Instagram https://instagram.com/x; YouTube https://youtube.com/y" -> links. Only http(s) URLs are accepted (never javascript:). */
export function parseSocial(text: string): { links: Social[]; error?: string } {
  const links: Social[] = [];
  const t = text.trim();
  if (!t) return { links };
  for (const part of t.split(";").map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\S[^\n]{0,29}?)\s+(https?:\/\/[^\s]{1,300})$/i.exec(part);
    if (!m) return { links, error: `Cannot read "${part.slice(0, 40)}". Use "Label https://address; Label2 https://address2"` };
    try { const u = new URL(m[2]); if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("scheme"); links.push({ label: m[1].trim(), href: u.toString() }); }
    catch { return { links, error: `Bad address in "${part.slice(0, 40)}"` }; }
    if (links.length > 8) return { links, error: "At most 8 links" };
  }
  return { links };
}

export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
