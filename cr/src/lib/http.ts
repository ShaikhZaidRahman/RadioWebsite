export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function str(v: unknown, name: string, min: number, max: number): string {
  if (typeof v !== "string") throw new HttpError(400, `${name} is required`);
  const s = v.trim();
  if (s.includes("\u0000")) throw new HttpError(400, `${name} contains an invalid character`); // PostgreSQL cannot store NUL
  if (s.length < min) throw new HttpError(400, `${name} must be at least ${min} character(s)`);
  if (s.length > max) throw new HttpError(400, `${name} must be at most ${max} characters`);
  return s;
}
export function oneOf<T extends string>(v: unknown, name: string, allowed: readonly T[]): T {
  if (typeof v !== "string" || !allowed.includes(v as T)) throw new HttpError(400, `${name} must be one of: ${allowed.join(", ")}`);
  return v as T;
}
export function int(v: unknown, name: string): number {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 2_147_483_647) throw new HttpError(400, `${name} must be a valid id`);
  return n;
}
