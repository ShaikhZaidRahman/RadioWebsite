#!/usr/bin/env bash
# Checks who can reach the Liquidsoap control port (finding 4). Run it ON THE HOST that runs AzuraCast; see docs/FIRST_DEPLOY_RUNBOOK.md.
#   PORT=8099 bash scripts/verify-control-port.sh [--allow ADDR]...          host-side: the port must be closed on every host address
#   TOKEN=... URL=http://web:8099 bash scripts/verify-control-port.sh --from-app "docker compose exec -T app"   also asks from inside the app container
# --allow ADDR: an address on which the port is meant to answer (only when you deliberately published it to one address).
# Exit 0 = every check passed, 1 = a check failed, 2 = could not run. Prints no secret.
PORT="${PORT:-8099}"; ALLOW=(); FROM_APP=""
while [ $# -gt 0 ]; do case "$1" in --allow) ALLOW+=("$2"); shift 2;; --from-app) FROM_APP="$2"; shift 2;; *) echo "unknown option $1" >&2; exit 2;; esac; done
fail=0; say() { printf '%-5s %s\n' "$1" "$2"; [ "$1" = FAIL ] && fail=1; return 0; }
tcp() { timeout 2 bash -c "exec 3<>/dev/tcp/$1/$PORT" 2>/dev/null; }   # 0 = a connection was accepted

if [ -n "${TOKEN:-}" ] && [ "${#TOKEN}" -lt 16 ]; then say FAIL "TOKEN is shorter than 16 characters: the script refuses every request"; fi

# 1. Host addresses
addrs=$( { echo 127.0.0.1; (hostname -I 2>/dev/null | tr ' ' '\n'); (command -v ip >/dev/null && ip -4 -o addr show | awk '{print $4}' | cut -d/ -f1); } | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' | sort -u)
[ -z "$addrs" ] && { echo "could not list host addresses" >&2; exit 2; }
for a in $addrs; do
  allowed=0; for x in "${ALLOW[@]}"; do [ "$x" = "$a" ] && allowed=1; done
  if tcp "$a"; then
    if [ $allowed = 1 ]; then say OK "$a:$PORT answers (allowed with --allow)"; else say FAIL "$a:$PORT ACCEPTS CONNECTIONS from this host: the control port is reachable there"; fi
  else say OK "$a:$PORT refused or filtered"; fi
done

# 2. Docker publishes
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  pub=$(docker ps --format '{{.Names}} {{.Ports}}' | grep -E "(:|->)${PORT}(/|->|,| |$)" | grep -E -- "->${PORT}/" || true)
  if [ -n "$pub" ]; then say FAIL "a container publishes $PORT: $pub"; else say OK "no running container publishes $PORT"; fi
else say SKIP "docker not usable here: published ports not checked"; fi

# 3. From the app container (needs URL and TOKEN)
if [ -n "$FROM_APP" ]; then
  : "${URL:?set URL, e.g. http://web:8099}"; : "${TOKEN:?set TOKEN}"
  probe='const [u,t]=[process.env.U,process.env.T];(async()=>{const r=async(h)=>{try{return (await fetch(u+"/status?item=0",{headers:h,signal:AbortSignal.timeout(3000)})).status}catch(e){return "no-connection"}};console.log(await r({"x-cr-token":t}),await r({}),await r({"x-cr-token":"x".repeat(40)}))})()'
  out=$($FROM_APP env U="$URL" T="$TOKEN" node -e "$probe" 2>&1 | tail -1)
  if [ "$out" = "200 401 401" ]; then say OK "from the app container: right token 200, no token 401, wrong token 401"; else say FAIL "from the app container expected '200 401 401' (right/none/wrong), got '$out'"; fi
fi
[ $fail = 0 ] && echo "RESULT: PASS" || echo "RESULT: FAIL"; exit $fail
