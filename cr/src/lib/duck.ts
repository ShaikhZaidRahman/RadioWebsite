/**
 * Music ducking while an announcement plays (Part 15, task 6). Pure parsing, no imports, so it is unit-checked in scripts/shell-test.mts.
 * Settings (all optional; a missing, empty, non-numeric or out-of-range value falls back to the default and is reported, never half-applied):
 *   CR_DUCK_LEVEL_PERCENT   music level while an announcement plays, percent of normal. 1..50, default 5 (about -26 dB).
 *   CR_DUCK_FADE_DOWN_SEC   seconds the music takes to fall to that level BEFORE the announcement starts. 0.2..10, default 1.
 *   CR_DUCK_FADE_UP_SEC     seconds the music takes to come back AFTER the announcement ended. 0.2..15, default 2.
 * The same names are read by liquidsoap/cr-routing.liq as defaults; the app also sends its values with every /announce request.
 */
export interface DuckSettings { levelPercent: number; fadeDownSec: number; fadeUpSec: number }
export const DUCK_DEFAULTS: DuckSettings = { levelPercent: 5, fadeDownSec: 1, fadeUpSec: 2 };
const RANGE = { level: [1, 50], down: [0.2, 10], up: [0.2, 15] } as const;

function one(raw: string | undefined, name: string, d: number, [lo, hi]: readonly [number, number], warnings: string[]): number {
  if (raw === undefined || raw.trim() === "") return d;
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n < lo || n > hi) { warnings.push(`${name}='${raw.trim().slice(0, 20)}' is not a number between ${lo} and ${hi}; using the default ${d}`); return d; }
  return n;
}
export function parseDuck(env: Record<string, string | undefined>): DuckSettings & { warnings: string[] } {
  const warnings: string[] = [];
  return {
    levelPercent: one(env.CR_DUCK_LEVEL_PERCENT, "CR_DUCK_LEVEL_PERCENT", DUCK_DEFAULTS.levelPercent, RANGE.level, warnings),
    fadeDownSec: one(env.CR_DUCK_FADE_DOWN_SEC, "CR_DUCK_FADE_DOWN_SEC", DUCK_DEFAULTS.fadeDownSec, RANGE.down, warnings),
    fadeUpSec: one(env.CR_DUCK_FADE_UP_SEC, "CR_DUCK_FADE_UP_SEC", DUCK_DEFAULTS.fadeUpSec, RANGE.up, warnings),
    warnings,
  };
}
/** dB of a percentage (5 -> -26.0). */
export const percentToDb = (p: number) => 20 * Math.log10(p / 100);
