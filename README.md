# WARDROBE//OS

Public, multi-user, zero-server-GPU Neo-Brutalist digital wardrobe and outfit studio built with **Next.js 16 (App Router)**, **TypeScript (`strict: true`)**, **Prisma 6 (SQLite / PostgreSQL)**, **Tailwind CSS v4**, **`rembg-webgpu`**, **`@heyputer/puter.js`**, and **`@google/genai`**.

## Hybrid Architecture Highlights

- **Tier 1 — Unlimited Free In-Browser Cutouts (\$0 server GPU):** Uses `rembg-webgpu` (`WebGPU FP16` → `WebGPU FP32` → `WASM FP32`) directly on the user's phone or desktop to remove backgrounds, crop to `alpha > 12`, and center onto uniform `1024×1024` transparent RGBA PNGs with 10% breathing margin. Zero server ONNX packages (`@imgly/*` are not installed).
- **Tier 2 — Dual-Mode AI Studio Steam & Remake:** Controlled via `NEXT_PUBLIC_STUDIO_REMAKE_MODE`:
  - `puter` *(default)*: Zero-budget user-pays flow via `@heyputer/puter.js` (`google/gemini-nano-banana-3` with fallback to `gemini-nano-banana-3`).
  - `credits`: Monetized server-side flow backed by an atomic reserve-before-call credit ledger (`CreditTransaction`), auto-refund on failure, pluggable `NanoBanana3Provider` / `Flux2KleinProvider`, and idempotent Polar.sh / Paddle / Stripe webhooks.
  - `hybrid`: Offers both Free via Puter Account and 1 Studio Credit side by side.
- **Multi-User Isolation:** Every DB query (`Garment`, `Outfit`, `CreditTransaction`) and every media read/write (`/api/media/{userId}/{originals|cutouts|studio|previews}/...`) is strictly scoped to `session.user.id`. `DEV_AUTH_BYPASS=true` is hard-blocked whenever `NODE_ENV === "production"`.
- **Direct-to-R2 / S3 Presigned Uploads:** Set `STORAGE_DRIVER=s3` with Cloudflare R2 or AWS S3 credentials so bulk mobile uploads go directly via `POST /api/uploads/presign`, bypassing serverless body limits.

## Quick Start (Local)

```bash
npm install
npx prisma generate
npx prisma db push
npm run db:seed   # optional: seeds demo user (5 credits), 12 sample garments, 3 outfits
npm run dev
```

## Verification Commands

```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```

## Environment Variables

See [.env.example](.env.example) for the full documented list:
- `DATABASE_URL`, `DATA_DIR`
- `STORAGE_DRIVER` (`"local"` | `"s3"`), `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`
- `DEV_AUTH_BYPASS` (`"true"` locally only), `SESSION_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_STUDIO_REMAKE_MODE` (`"puter"` | `"credits"` | `"hybrid"`), `NEXT_PUBLIC_PUTER_IMAGE_MODEL`
- `STUDIO_SERVER_PROVIDER` (`"nano-banana-3"` | `"flux-2-klein"`), `GEMINI_API_KEY`, `AI_IMAGE_MODEL`, `AI_TEXT_MODEL`, `FLUX_API_URL`, `FLUX_API_KEY`
- `AI_MOCK_MODE`, `BILLING_MOCK_MODE`, `PAYMENT_PROVIDER` (`"polar"` | `"paddle"` | `"stripe"`), `PAYMENT_API_KEY`, `PAYMENT_WEBHOOK_SECRET`
- `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (optional sliding-window rate limiter)
