Session 14 helper scripts (sandbox-specific: paths are /home/claude/work/{cr,college-radio} and /home/claude/mut; edit before reuse).
- build-e2e.sh: builds college-radio into .next-e2e with the ports site.e2e.mjs bakes in (SITE_E2E_BASE=5900), so `SITE_E2E_SKIP_BUILD=1 npm run test:site` can reuse it.
- run-mutation.sh <nonce|nptl|sctl>: backup, apply ONE website mutation (marker text MUTATION), build, run test:site, restore by checksum, count MUTATION left in src.
- matrix.sh + steps.txt: resumable matrix (label|dir|command); skips labels already in results.tsv; BUDGET seconds per call.
