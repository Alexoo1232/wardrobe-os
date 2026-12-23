# WARDROBE//OS

Neo-Brutalist digital wardrobe, AI garment studio, outfit composer (`SLOTS` + `CANVAS`), and outfit generator built with **Next.js 16 (App Router)**, **TypeScript (`strict: true`)**, **Prisma 6 (SQLite)**, **Tailwind CSS v4**, and **`@google/genai`**.

## Quick Start (Local)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` (already seeded from `.env.example` with `AI_MOCK_MODE="true"` for offline exploration):
   ```bash
   GEMINI_API_KEY="your-key-here"   # required when AI_MOCK_MODE="false"
   AI_MOCK_MODE="false"             # "true" uses deterministic mock studio flat-lays
   APP_PASSCODE=""                  # leave empty to bypass auth in local dev
   SESSION_SECRET="long-random-str" # independent secret for HMAC-signed session cookies
   ```
3. Initialize SQLite database (`./data/wardrobe.db` with WAL mode):
   ```bash
   npm run db:generate
   npm run db:push
   ```
4. *(Optional)* Load 12 studio sample garments & 3 sample outfits:
   ```bash
   npm run db:seed
   ```
5. Start the dev server:
   ```bash
   npm run dev
   ```

## Production Docker Deployment

The Dockerfile uses **`node:22-bookworm-slim`** (never Alpine/musl) so `sharp` and `@imgly/background-removal-node` (`onnxruntime-node`) native binaries and ONNX/WASM assets work reliably.

```bash
docker compose up --build -d
```

- The entire `./data` directory is mounted to `/app/data`, preserving `/app/data/wardrobe.db`, its `-wal`/`-shm` sidecars, and all private uploads under `/app/data/uploads/{originals,processed,previews}`.
- Always set `APP_PASSCODE` and a strong random `SESSION_SECRET` when exposing publicly. The server logs a loud warning if `APP_PASSCODE` is unset with `NODE_ENV=production`.

## Security & Architecture Highlights

- **Private Storage:** Uploads live strictly outside `public/` under `DATA_DIR/uploads/{originals,processed,previews}` and are served only through `/api/media/[...path]` with `path.resolve` prefix validation and `Cache-Control: private, max-age=86400`.
- **Defense-in-Depth Auth:** Enforced in both Next.js 16 `src/proxy.ts` and every `/api/*` and `/api/media/*` route handler (`crypto.timingSafeEqual` passcode verification, HMAC-SHA256 cookies, IP rate limiting, `Secure` flag conditional on HTTPS).
- **AI Pipeline:** Category-aware normalization prompts onto neutral `#DCDCDC` studio gray with ~10% margin, pluggable `BackgroundRemover` (`@imgly/background-removal-node` with `sharp` border flood-fill fallback), exponential backoff on 429/transient errors, and immediate persistence of `processedImageUrl` before Step 2 vision tagging.
- **Database Portability:** Standard relational Prisma schema (`Garment`, `Outfit`, `OutfitItem`). To migrate to PostgreSQL / Supabase, switch `provider = "postgresql"` in `prisma/schema.prisma`, update `DATABASE_URL`, and run Prisma migrations.
- **Storage Portability:** Abstracted behind `StorageService` in `src/lib/storage/` (`LocalStorageAdapter` default, `S3StorageAdapter` stub ready for S3/R2).
