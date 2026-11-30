# Stage 1: Install dependencies & build server + web
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Build tools for better-sqlite3 native compilation if needed
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.base.json ./
COPY server/package.json ./server/package.json
COPY web/package.json ./web/package.json

RUN npm ci

COPY server ./server
COPY web ./web

RUN npm run build && npm prune --omit=dev

# Stage 2: Minimal production runtime for Cloud Run
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/server/package.json ./server/package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/server/src/db/migrations ./server/src/db/migrations
COPY --from=builder /app/web/dist ./web/dist
COPY data/pdfs ./data/pdfs

RUN mkdir -p /app/data

EXPOSE 8080

CMD ["node", "server/dist/index.js"]
