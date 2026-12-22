export const LIMITS = { name: 40, title: 120, artist: 120, message: 300, contact: 120, email: 100, mobile: 20 };
export type SongRequestInput = { name: string; title: string; artist: string; message: string; contact: string };
export const clean = (s: unknown, max: number) => typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
// Small maintained list of throwaway-mail domains; add to it as they turn up.
const DISPOSABLE = ["mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "temp-mail.org", "yopmail.com", "trashmail.com", "getnada.com", "sharklasers.com", "throwawaymail.com", "maildrop.cc", "dispostable.com"];
const DUMMY = ["example.com", "example.org", "example.net", "test.com", "abc.com", "asdf.com"];

export function isEmail(s: string): boolean {
  if (s.length > LIMITS.email || /\s|\.\./.test(s)) return false;
  const m = /^([a-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64})@((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{2,59}))$/i.exec(s);
  if (!m) return false;
  const local = m[1].toLowerCase(), domain = m[2].toLowerCase(), tld = m[3].toLowerCase();
  if (local.startsWith(".") || local.endsWith(".") || ["test", "invalid", "local", "localhost", "example"].includes(tld)) return false;
  if ([...DUMMY, ...DISPOSABLE].some(d => domain === d || domain.endsWith(`.${d}`))) return false;
  return !/^(.)\1{3,}$/.test(local) && !/^(asdf|sdfg|qwer|zxcv|hjkl)[asdfghjklqwerzxcv]*$/.test(local);
}

/** Indian mobile number as 10 digits, or null. */
export function indianMobile(s: string): string | null {
  const m = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(s.replace(/[\s-]/g, ""));
  if (!m) return null;
  const n = m[1], step = (d: number) => [...n].every((c, i) => i === 0 || (Number(c) - Number(n[i - 1]) + 10) % 10 === d);
  return /^(\d{1,5})\1+$/.test(n) || step(1) || step(9) ? null : n;
}

export function validateRequest(raw: any): { value: SongRequestInput; errors: Partial<Record<keyof SongRequestInput, string>>; spam: boolean } {
  const value = { name: clean(raw?.name, LIMITS.name), title: clean(raw?.title, LIMITS.title), artist: clean(raw?.artist, LIMITS.artist), message: clean(raw?.message, LIMITS.message), contact: "" };
  const email = clean(raw?.email, 255), mobile = clean(raw?.mobile, 40);
  const errors: Partial<Record<keyof SongRequestInput | "email" | "mobile", string>> = {};
  if (!value.title) errors.title = "Enter the song title.";
  if (!value.artist) errors.artist = "Enter the artist.";
  const phone = indianMobile(mobile);
  if (!email && !mobile) errors.email = "Enter an email address or a mobile number, for example name@gmail.com or 98301 47265.";
  if (email && !isEmail(email)) errors.email = "Enter a real email address, for example name@gmail.com.";
  if (mobile && !phone) errors.mobile = "Enter a 10-digit Indian mobile number, for example 98301 47265.";
  value.contact = [isEmail(email) ? email : "", phone ?? ""].filter(Boolean).join(" / "); // one string on the wire to the Control Room
  return { value, errors, spam: typeof raw?.website === "string" && raw.website.length > 0 };
}
