#!/bin/bash
# usage: run-mutation.sh <nonce|nptl|sctl>   one mutation, build, test:site, restore
cd /home/claude/work/college-radio
case "$1" in
  nonce) F=src/lib/csp.ts;;
  nptl)  F=src/lib/nowPlayingCache.ts;;
  sctl)  F=src/lib/siteContent.ts;;
  *) echo bad; exit 2;;
esac
cp "$F" /home/claude/mut/$1.orig; SUM=$(sha256sum "$F" | cut -d' ' -f1)
python3 - "$1" "$F" <<'PY'
import sys
k,f=sys.argv[1:]; s=open(f).read()
if k=="nonce":
    old="'nonce-${nonce}' "; new=""
    assert old in s; s=s.replace(old,new,1)+"\n// MUTATION: nonce removed from script-src\n"
elif k=="nptl":
    old='export const cacheMs = () => secs(process.env.NOWPLAYING_CACHE_SECONDS, 8, 1, 30) * 1000;'
    new='export const cacheMs = () => 0; // MUTATION: cache TTL ignored'
    assert old in s; s=s.replace(old,new,1)
else:
    old='const ttlMs = () => secs(process.env.CONTENT_CACHE_SECONDS, 60, 0, 3600) * 1000;'
    new='const ttlMs = () => 0; // MUTATION: content TTL ignored'
    assert old in s; s=s.replace(old,new,1)
open(f,"w").write(s)
PY
echo "mutated $F:"; grep -n MUTATION "$F"
/home/claude/mut/build-e2e.sh
export PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright
SITE_E2E_SKIP_BUILD=1 timeout 200 npm run test:site > /home/claude/mut/site-mut-$1.log 2>&1; echo "test:site exit=$?"
cp /home/claude/mut/$1.orig "$F"
[ "$(sha256sum "$F" | cut -d' ' -f1)" = "$SUM" ] && echo "RESTORED $F (sha matches)" || echo "RESTORE MISMATCH"
echo "MUTATION left in src: $(grep -rn MUTATION src | wc -l)"
echo "ok count: $(grep -c '^ok' /home/claude/mut/site-mut-$1.log)"; grep -E "^(FAIL|not ok)|^[A-Za-z].*failed" /home/claude/mut/site-mut-$1.log | head -5
