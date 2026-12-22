/**
 * CSV for spreadsheets, safe against formula injection (OWASP "CSV injection").
 * A cell whose first visible character is = + - @ (or | % for DDE-style payloads) or that starts with a tab or carriage return is prefixed with an apostrophe,
 * so Excel, LibreOffice and Google Sheets show it as text instead of running it. Every cell is quoted; quotes are doubled.
 */
const DANGEROUS = /^[\s\u0000-\u001f ﻿]*[=+\-@|%]/;
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  s = s.replace(/\u0000/g, "");
  if (DANGEROUS.test(s) || /^[\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}
export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
