#!/bin/bash
# Same build the site.e2e.mjs makes itself (SITE_E2E_BASE=5900), so SITE_E2E_SKIP_BUILD=1 can reuse it.
cd /home/claude/work/college-radio
rm -rf .next-e2e
env -i PATH="$PATH" HOME="$HOME" NEXT_PUBLIC_RADIO_STREAM_URL=http://127.0.0.1:5901/icecast.mp3 NEXT_PUBLIC_RADIO_HLS_URL=http://127.0.0.1:5901/hls/live.m3u8 \
  NEXT_PUBLIC_AZURACAST_BASE_URL=http://127.0.0.1:5902 NEXT_PUBLIC_AZURACAST_STATION_ID=e2e NEXT_PUBLIC_SITE_URL=http://127.0.0.1:5910 \
  NODE_ENV=production NEXT_DIST_DIR=.next-e2e node_modules/.bin/next build 2>&1 | tail -3
echo build-exit=${PIPESTATUS[0]}
