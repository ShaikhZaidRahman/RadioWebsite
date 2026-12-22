#!/bin/bash
# Mutation check for the emergency output (task 7): switch ONE safeguard off at a time, rebuild, expect `npm run test:emergency` to FAIL, restore by checksum.
# Mutations: nogrant (the forced-announcement grant is not checked on start), nophrase (the typed phrase is not checked), nosingle (a second active event is allowed),
#            noaudit (a refused start is not audited), randomexcl (random may choose the emergency clip), tokens (Liquidsoap accepts the announcement token on emergency routes).
# Each run needs a rebuild (the test starts `next start`), so this takes several minutes. usage: mutate-emergency.sh [tag ...]
set -u
CR="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$CR"
TAGS=("$@"); [ ${#TAGS[@]} -eq 0 ] && TAGS=(nogrant nophrase nosingle noaudit randomexcl tokens)
fileof() { case "$1" in nogrant|nophrase|noaudit) echo src/app/api/emergency/start/route.ts;; nosingle|randomexcl) echo src/lib/adapters/storage.ts;; tokens) echo liquidsoap/cr-emergency.liq;; esac; }
bad=0
for t in "${TAGS[@]}"; do
  F=$(fileof "$t"); BAK="$(mktemp -d)/orig"; cp "$F" "$BAK"; SUM=$(sha256sum "$F" | cut -d' ' -f1)
  python3 - "$t" "$F" <<'PY' || { echo "tag $t: cannot mutate"; cp "$BAK" "$F"; bad=1; continue; }
import sys
t,f=sys.argv[1:]; s=open(f).read()
M={
 "nogrant": ('if (!canUser(g.user, "announcement:force")) await refuse(', 'if ((Math.random() < 0) && !canUser(g.user, "announcement:force")) await refuse('),
 "nophrase": ('if (body.confirm !== EMERGENCY_PHRASE) await refuse(', 'if ((Math.random() < 0) && body.confirm !== EMERGENCY_PHRASE) await refuse('),
 "noaudit": ('const refuse = async (status: number, why: string, msg: string) => { await auditEmergencyDenied(g.user, why, null); throw', 'const refuse = async (status: number, why: string, msg: string) => { throw'),
 "nosingle": ("WHERE NOT EXISTS (SELECT 1 FROM emergency_events WHERE state = 'active')`", "WHERE 1 = 1`"),
 "randomexcl": (" AND id NOT IN (SELECT announcement_id FROM emergency_settings WHERE announcement_id IS NOT NULL)", ""),
 "tokens": ("good = em_on and cr_same(given, em_token)", "good = em_on and (cr_same(given, em_token) or cr_same(given, cr_token))"),
}
a,b=M[t]
if s.count(a)!=1: sys.exit("expected exactly one match for "+t+", found %d"%s.count(a))
open(f,"w").write(s.replace(a,b+(" /* MUTATION */" if f.endswith(".ts") else "")))
print("mutated", f)
PY
  if [ "$t" != "tokens" ]; then npm run -s build > "/tmp/emergency-mut-build-$t.log" 2>&1 || { echo "tag $t: build failed"; cp "$BAK" "$F"; bad=1; continue; }; fi
  if npm run -s test:emergency > "/tmp/emergency-mut-$t.log" 2>&1; then echo "tag $t: TEST STILL PASSES  <-- NOT DETECTED"; bad=1
  else echo "tag $t: detected -> $(grep -a '^FAIL' /tmp/emergency-mut-$t.log | head -1 | cut -c1-150)"; fi
  cp "$BAK" "$F"
  [ "$(sha256sum "$F" | cut -d' ' -f1)" = "$SUM" ] || { echo "RESTORE MISMATCH after $t"; bad=1; }
done
echo "MUTATION markers left in src: $(grep -rn 'MUTATION' src liquidsoap | wc -l)"
echo "rebuilding the restored code..."; npm run -s build > /tmp/emergency-mut-final-build.log 2>&1 && echo "final build ok" || { echo "final build FAILED"; bad=1; }
[ $bad -eq 0 ] && echo "ALL MUTATIONS DETECTED" || echo "PROBLEMS (see above)"; exit $bad
