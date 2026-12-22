# One image for both the web app and the queue worker (docker-compose.yml picks the command). See docs/DEPLOY.md.
# NOT BUILT in the development environment (no registry access): only the file set and production install were rehearsed.
FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./

FROM base AS build
RUN npm ci
COPY . .
RUN npm run build && rm -rf .next/cache

FROM base
ENV NODE_ENV=production
# ffmpeg encodes the desk microphone (Go live)
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/.next ./.next
COPY next.config.mjs tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations
# Volumes mounted here take this ownership when first created.
RUN mkdir -p data/audio data/tmp && chown -R node:node data .next
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-p", "3000"]
