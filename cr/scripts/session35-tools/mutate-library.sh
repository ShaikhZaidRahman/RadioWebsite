#!/bin/bash
# Mutation check for the three safeguards added to src/lib/random.ts in session 35 (tags quietdate, expiry, eventday):
# switch ONE off at a time, expect `npm run test:library` to FAIL, restore by checksum. Needs `npm run build` first (test:library starts a real server).
# usage: mutate-library.sh [tag ...]      Database: SQLite (CR_TEST_DB=postgres for PG).
set -u
CR="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$CR"
F=src/lib/random.ts; BAK="$(mktemp -d)/random.ts.orig"
TAGS=("$@"); [ ${#TAGS[@]} -eq 0 ] && TAGS=(quietdate expiry eventday)
cp "$F" "$BAK"; SUM=$(sha256sum "$F" | cut -d' ' -f1)
restore() { cp "$BAK" "$F"; }
trap restore EXIT
echo "baseline sha256 $SUM"
npm run -s test:library > /tmp/library-baseline.log 2>&1 && echo "baseline: PASS" || { echo "baseline FAILS; fix before mutating"; exit 2; }
bad=0
for t in "${TAGS[@]}"; do
  restore
  python3 - "$t" "$F" <<'PY' || { echo "tag $t: cannot mutate"; bad=1; continue; }
import sys
t,f=sys.argv[1:]; lines=open(f).read().split("\n")
hit=[i for i,l in enumerate(lines) if l.rstrip().endswith("// SAFEGUARD:"+t)]
if len(hit)!=1: sys.exit("expected exactly one line tagged "+t+", found %d"%len(hit))
i=hit[0]; l=lines[i]
if t=="quietdate": n=l.replace("if (","if (false && ",1)
elif t=="expiry": n=l.replace("!isExpired(c.announcement.expires_on, now, s.timezone)","true")
elif t=="eventday": n=l.replace("eventIds ? all.filter((c) => eventIds.includes(c.announcement.id)) : all","all")
else: sys.exit("unknown tag")
if n==l: sys.exit("mutation did not change the line")
lines[i]=n+" // MUTATION"; open(f,"w").write("\n".join(lines)); print("mutated line %d: %s"%(i+1,n.strip()[:120]))
PY
  if npm run -s test:library > "/tmp/library-mut-$t.log" 2>&1; then echo "tag $t: TEST STILL PASSES  <-- NOT DETECTED"; bad=1
  else echo "tag $t: detected -> $(grep -a '^FAIL' /tmp/library-mut-$t.log | head -1 | cut -c1-150)"; fi
  restore
  [ "$(sha256sum "$F" | cut -d' ' -f1)" = "$SUM" ] || { echo "RESTORE MISMATCH after $t"; bad=1; }
done
restore
[ "$(sha256sum "$F" | cut -d' ' -f1)" = "$SUM" ] && echo "RESTORED (sha256 matches)" || { echo "RESTORE MISMATCH"; bad=1; }
echo "MUTATION markers left in src: $(grep -rn 'MUTATION' src | wc -l)"
[ $bad -eq 0 ] && echo "ALL MUTATIONS DETECTED" || echo "PROBLEMS (see above)"; exit $bad
