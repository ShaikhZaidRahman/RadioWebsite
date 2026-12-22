# Load test (simulated listeners)

`scripts/loadtest.mjs` runs N simulated HLS listeners (poll the live playlist, fetch each new segment once, join near the live edge) plus the `/api/now-playing` poll, against any base URL, and reports requests, failures, p50/p95/p99/max latency per kind, bytes and the generator's own event-loop lag.

```
node scripts/loadtest.mjs --base https://radio.example --hls /hls/live.m3u8 --listeners 500 --duration 60
npm run loadtest:local -- --steps 25,300 --duration 30    # local rig, builds .next-load unless --skip-build
```

The local rig starts an ffmpeg HLS stream (128 kbit/s MP3 in MPEG-TS, 4 s segments), a MOCK AzuraCast, the real built website and apt nginx in front. Needs ffmpeg with libmp3lame and nginx on the PATH.

**Not** an AzuraCast test, **not** a CDN test, **not** the Docker `proxy` service, no audio decoding. One machine runs generator, nginx, website and ffmpeg together.

Measured in session 16 (Ubuntu 24.04 sandbox, nginx 1.24.0, mock upstream, 0 failed requests in both):
| listeners | duration | requests | Mbit/s | segment p95 | now-playing p95 | mock AzuraCast calls |
|---|---|---|---|---|---|---|
| 25 | 22 s | 488 | 4.8 | 4 ms | 26 ms | 2 |
| 300 | 32 s | 7413 | 47.4 | 4.9 ms | 14 ms | 3 |

Now-playing from 300 listeners cost 3 upstream calls (8 s cache). Real audience limits depend on the AzuraCast host, uplink and CDN, none of which this measured.

## Session 36 run (task 6, 2,000 simulated listeners)
Sandbox: 1 CPU, 4 GB RAM, Node 22.23.5, nginx 1.24.0. Generator, nginx, the website (`next start`), ffmpeg and the mock AzuraCast all ran on that one CPU. `loadtest-local.mjs` gained `--extra "<args>"`, passed through to `loadtest.mjs` (for example `--extra "--now-playing none"`).

| run | listeners | requests | failed | Mbit/s | generator lag mean / max | notes |
|---|---|---|---|---|---|---|
| playlist + segments + now-playing | 300 | 10,003 | 0 | 47.1 | 1.1 / 22 ms | clean |
| same | 1,000 | 32,780 | 0 | 152.6 | 19.3 / 257 ms | generator flagged saturated; now-playing p95 1.5 s |
| same | 2,000 | 30,762 | 3,865 (12.56%) | 214.5 | 445 / 2,063 ms | all failures are now-playing timeouts (5 s); generator saturated; exit 1 |
| HLS only (`--now-playing none`) | 2,000 | 59,170 | 0 | 314.9 | 13.4 / 120 ms | playlist p95 106 ms, segment p95 130 ms |
| now-playing only (`--hls none`) | 2,000 | 7,727 | 0 | 0.14 | 1 / 30 ms | p50 33 ms, p95 936 ms, p99 1,037 ms; mock AzuraCast asked 4 times |

Reading: nginx served 2,000 HLS listeners with no failures. In the full mix at 2,000 the single CPU was saturated (generator lag over 2 s, flagged by the tool), so those latencies and the 12.56% failures are NOT trustworthy as a measure of the website; they mean "this one machine is too small to run all parts and 2,000 pollers". The website now-playing route alone handled 2,000 listeners without failure, but with p95 near 1 s on the shared CPU. The full mix at 2,000 was run once. Not a CDN test, not AzuraCast, not real players, not real network. A multi-machine run was not possible.

## Part 14: stages, pass/fail rule and merging
`scripts/loadtest.mjs` now takes `--steps 1000,5000,10000,15000,18000` (replaces `--listeners`; each stage runs `--duration` seconds, `--pause` seconds apart) and has `--help`.

**Exit codes.** 0: every stage had at most `--max-error-rate` (default 1) percent failed requests AND the load generator was not saturated. 1: some stage failed the error limit, or the generator's event-loop lag went over 250 ms (before, the tool only printed a flag, and only in text mode). 2: bad usage. The JSON report has `saturated`, `verdict` and `pass`.

**Several instances.** One Node process on one machine cannot honestly generate 15,000 pollers, so run one instance per machine with the same `--steps` and `--json`, then:
```
node scripts/loadtest.mjs --base https://radio.example --steps 1000,5000 --json > a.json     # machine A
node scripts/loadtest.mjs --base https://radio.example --steps 1000,5000 --json > b.json     # machine B
node scripts/loadtest.mjs --merge a.json b.json                                              # add --json for JSON
```
Counts, statuses and bytes are added; the failure rate is recomputed from the totals; lag max is the largest of the instances; a saturated instance saturates the merge. Percentiles of a merge are estimated from merged histograms and are only accurate to about 20 %.

**What this does and does not show.** `npm run test:loadtest` tests the tool itself (parsing, the 1 % and saturation rules, `--steps`, `--merge`, `--help`) against a tiny local server. Only reduced stages were run on the one-CPU sandbox (see HANDOFF for the numbers). **Reduced stages do not prove that 15,000 listeners work**: the 15,000 and 18,000 stages need several generator machines, a real AzuraCast/HLS origin and the real CDN, none of which were available.

NOT VERIFIED

