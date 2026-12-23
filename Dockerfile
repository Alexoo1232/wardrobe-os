# Debian Bookworm slim (glibc) for native sharp (libvips) & Prisma SQLite.
# Uses gemini-nano-banana-3 native RGBA transparency + pure-sharp cutout fallback (no heavy ONNX deps).
FROM node:22-bookworm-slim AS base

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    openssl \
    libvips \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV DATA_DIR=/app/data
ENV DATABASE_URL=file:/app/data/wardrobe.db

# 1. Install dependencies (sharp + Prisma)
FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci

# 2. Generate Prisma client & build Next.js
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate
RUN npm run build

# 3. Runtime stage
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATA_DIR=/app/data
ENV DATABASE_URL=file:/app/data/wardrobe.db

RUN mkdir -p /app/data/uploads/originals /app/data/uploads/processed /app/data/uploads/previews

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY docker-entrypoint.sh ./docker-entrypoint.sh
RUN sed -i 's/\r$//' ./docker-entrypoint.sh && chmod +x ./docker-entrypoint.sh

EXPOSE 3000

ENTRYPOINT ["./docker-entrypoint.sh"]
