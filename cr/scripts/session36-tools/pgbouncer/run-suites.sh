#!/bin/bash
# usage: run-suites.sh session|transaction   (PgBouncer in that mode must already listen on 127.0.0.1:6432; see README below)
# Setup used in session 36 (Ubuntu 24.04, apt pgbouncer 1.22.0, postgresql-16, role cr/crtest):
#   mkdir -p /tmp/pgb; printf '"cr" "crtest"\n' > /tmp/pgb/userlist.txt; cp pgb-*.ini /tmp/pgb/; chown -R postgres /tmp/pgb
#   su postgres -c "pgbouncer -d /tmp/pgb/pgb-session.ini"      # later: kill $(cat /tmp/pgb/pgb-session.pid); start pgb-transaction.ini
# Each suite creates and drops its own database THROUGH the pooler (wildcard database entry). Results go to /tmp/pgb/results-<mode>.txt.
cd "$(dirname "$0")/../../.." || exit 1
mkdir -p /tmp/pgb
export CR_TEST_PG_URL=postgres://cr:crtest@127.0.0.1:6432/postgres
for s in test:parity test:smoke:pg test:backend:pg test:worker:pg test:website:pg test:library:pg test:random:pg test:health:pg test:admin:pg test:piper:pg test:crossproc:pg; do
  t0=$(date +%s); timeout 280 npm run $s > /tmp/pgb/$1-$s.log 2>&1; c=$?
  echo "$1 $s exit=$c $(( $(date +%s)-t0 ))s :: $(grep -E 'passed|failed|ok:' /tmp/pgb/$1-$s.log | tail -1 | cut -c1-120)" >> /tmp/pgb/results-$1.txt
done
echo DONE >> /tmp/pgb/results-$1.txt
