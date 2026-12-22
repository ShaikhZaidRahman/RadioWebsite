/** "21:00" becomes "9:00 PM" (the design shows broadcast slots in the 12-hour form). Anything that is not HH:MM is returned unchanged. */
export function fmt12(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm); if (!m) return hhmm;
  const h = +m[1], ap = h >= 12 ? "PM" : "AM"; return `${h % 12 || 12}:${m[2]} ${ap}`;
}
