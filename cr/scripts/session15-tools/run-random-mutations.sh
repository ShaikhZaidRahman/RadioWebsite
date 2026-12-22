#!/bin/bash
# Mutation check for src/lib/random.ts: switch ONE tagged safeguard off at a time, expect `npm run test:random` to FAIL,
# restore by checksum, and prove no mutation is left. usage: run-random-mutations.sh [tag ...]   (default: all tags)
# Run from anywhere; uses the cr project that contains this script. Database: SQLite (set CR_TEST_DB=postgres for PG).
set -u
CR="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$CR"
F=src/lib/random.ts; BAK="$(mktemp -d)/random.ts.orig"
TAGS=("$@"); [ ${#TAGS[@]} -eq 0 ] && TAGS=(pause hours gap livedj livedj-unknown queue repeat destination audit)
cp "$F" "$BAK"; SUM=$(sha256sum "$F" | cut -d' ' -f1)
restore() { cp "$BAK" "$F"; }
trap restore EXIT
echo "baseline (unmutated) sha256 $SUM"
npm run -s test:random > /tmp/random-baseline.log 2>&1 && echo "baseline: PASS" || { echo "baseline FAILS; fix before mutating"; exit 2; }
bad=0
for t in "${TAGS[@]}"; do
  restore
  python3 - "$t" "$F" <<'PY' || { echo "tag $t: cannot mutate"; bad=1; continue; }
import sys,re
t,f=sys.argv[1:]; lines=open(f).read().split("\n"); hit=[i for i,l in enumerate(lines) if ("SAFEGUARD:"+t) in l and re.search(r"//\s*SAFEGUARD:"+re.escape(t)+r"\s*$|//\s*SAFEGUARD:"+re.escape(t)+r"\b",l)]
hit=[i for i in hit if lines[i].rstrip().endswith("SAFEGUARD:"+t)]
if len(hit)!=1: sys.exit("expected exactly one line tagged "+t+", found %d"%len(hit))
i=hit[0]; l=lines[i]
if t=="repeat": n=l.replace(".filter((c) => c.announcement.id !== s.last_announcement_id)",".filter(() => true)")
elif t=="destination": n=l.replace("destination: pick.destination","destination: \"BOTH\"")
elif t=="audit":
    n=l.replace('action: "random_trigger"','action: "random_trigger_MUTATED"')
else: n=l.replace("if (","if (false && ",1)
if n==l: sys.exit("mutation did not change the line")
lines[i]=n+" // MUTATION"; open(f,"w").write("\n".join(lines)); print("mutated line %d: %s"%(i+1,n.strip()[:110]))
PY
  if npm run -s test:random > "/tmp/random-mut-$t.log" 2>&1; then echo "tag $t: TEST STILL PASSES  <-- NOT DETECTED"; bad=1
  else echo "tag $t: detected -> $(grep -a -E '^FAIL' /tmp/random-mut-$t.log | head -1 | cut -c1-140; [ -z "$(grep -a '^FAIL' /tmp/random-mut-$t.log)" ] && tail -1 /tmp/random-mut-$t.log | cut -c1-140)"; fi
  restore
  [ "$(sha256sum "$F" | cut -d' ' -f1)" = "$SUM" ] || { echo "RESTORE MISMATCH after $t"; bad=1; }
done
restore
[ "$(sha256sum "$F" | cut -d' ' -f1)" = "$SUM" ] && echo "RESTORED (sha256 matches)" || { echo "RESTORE MISMATCH"; bad=1; }
echo "MUTATION markers left in src: $(grep -rn 'MUTATION' src | wc -l)"
npm run -s test:random > /tmp/random-after.log 2>&1 && echo "after restore: test:random PASS" || { echo "after restore FAILS"; bad=1; }
[ $bad -eq 0 ] && echo "ALL MUTATIONS DETECTED" || echo "PROBLEMS (see above)"; exit $bad
