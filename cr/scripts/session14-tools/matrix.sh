#!/bin/bash
# resumable matrix: reads steps.txt (label|dir|command), skips labels already in results.tsv, stops launching new steps after BUDGET seconds
export PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright
WORK="${WORK:-$(cd "$(dirname "$0")/../../.." && pwd)}"; OUT="${OUT:-/tmp/cr-matrix}"; mkdir -p "$OUT"; STEPS="$(cd "$(dirname "$0")" && pwd)/steps.txt"; export PGPASSWORD=crtest PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-/opt/pw-browsers}"; cd "$OUT"; START=$(date +%s); BUDGET=${BUDGET:-200}
while IFS='|' read -r label dir cmd; do
  [ -z "$label" ] && continue
  grep -q "^$label	" results.tsv 2>/dev/null && continue
  [ $(( $(date +%s) - START )) -gt $BUDGET ] && { echo "budget reached, next: $label"; exit 0; }
  if [[ "$label" =~ ^cr:(routing|routing:azuracast|control-port)$ ]] && ! command -v liquidsoap >/dev/null; then printf '%s\tSKIP\t0s\trc=-\tliquidsoap 2.4.5 not installed: UNVERIFIED\n' "$label" >> results.tsv; echo "$label SKIP (no liquidsoap)"; continue; fi
  if [[ "$label" =~ ^cr:ops-(monitor|watchdog)$ ]] && { ! command -v icecast2 >/dev/null || ! command -v ffmpeg >/dev/null; }; then printf '%s\tSKIP\t0s\trc=-\ticecast2 or ffmpeg not installed: UNVERIFIED\n' "$label" >> results.tsv; echo "$label SKIP (no icecast2/ffmpeg)"; continue; fi
  if [[ "$label" =~ ^cr:piper ]] && { [ -z "${PIPER_BIN:-}" ] || [ -z "${PIPER_MODEL_DIR:-}" ] || [ ! -x "${PIPER_BIN:-/nonexistent}" ]; }; then printf '%s\tSKIP\t0s\trc=-\tPIPER_BIN / PIPER_MODEL_DIR not set (no Piper voice): UNVERIFIED\n' "$label" >> results.tsv; echo "$label SKIP (no piper)"; continue; fi
  t0=$(date +%s)
  ( cd "$WORK/$dir" && eval "timeout ${STEP_TIMEOUT:-280} $cmd" ) > "$label.log" 2>&1; rc=$?
  t=$(( $(date +%s) - t0 ))
  last=$(grep -aE "checks? passed|passed|PASS|ok$|0 vulnerabilities|found 0" "$label.log" | tail -1 | cut -c1-110)
  [ $rc -eq 0 ] && st=PASS || st=FAIL
  printf '%s\t%s\t%ss\trc=%s\t%s\n' "$label" "$st" "$t" "$rc" "$last" >> results.tsv
  echo "$label $st ${t}s rc=$rc | $last"
done < "$STEPS"
echo "ALL DONE"
