# Live Chess — Production & Operations Handoff Runbook

## 1. Architecture Overview

Live Chess is a `pnpm` + Turborepo TypeScript monorepo built for Cloudflare Workers, D1, and R2:

| Path | Role |
|---|---|
| `apps/api` | Hono on Cloudflare Workers, R2 WASM streaming, Cron sync, decoupled `api/rpc` contract |
| `apps/web` | React 19 + Vite 8 + Tailwind CSS v4 + TanStack Router (`lazyRouteComponent`), Query, Form, Table v9 + Zustand + Stockfish 19 WASM |
| `packages/shared` | `@repo/shared` — Zod v4 schemas, domain constants, error envelope types |
| `packages/db` | `@repo/db` — Kysely D1 adapter, repository queries (all SQL isolated here), D1 SQL migrations |
| `packages/auth` | `@repo/auth` — Better Auth (email/password + anonymous guest migration, D1-backed rate limiting, `cookieCache`) |
| `infra/security` | Semgrep custom rules (`semgrep/rules.yml`) & Gitleaks allowlist (`gitleaks.toml`) |

> **Local-only files never committed:** `apps/web/public/assets/` (raw personal photos), `apps/web/public/engine/stockfish-19*.wasm` (94–95 MB binaries served from R2 in prod), `data/` (legacy SQLite archive if present), `.dev.vars`, `.env*`.

## 2. Cloudflare Resources (Production)

- **Account:** `Hun.wrk0966@gmail.com`'s Account (`7be15ff3754d5ce069e4358d52514684`)
- **Worker:** `live-chess` → `https://live-chess.hun-wrk0966.workers.dev`
- **D1 Database:** `live-chess-db` (`c6f05326-03d4-47ee-b5cd-fa20f052dba9`)
- **R2 Bucket:** `live-chess-engine` (objects: `engine/stockfish-19.wasm`, `engine/stockfish-19-single.wasm`)
- **Cron Trigger:** `*/15 * * * *` (24h main-account Chess.com head sync + 1 pending archive month backfill per tick)

### Single-Origin Workers vs. Separate Cloudflare Pages

Production uses **single-origin Workers + Static Assets** (`apps/api/wrangler.jsonc` serves `apps/web/dist`) so:
- Session cookies remain strictly first-party (`SameSite=Lax; HttpOnly; Secure`) with zero Safari/iOS third-party blocking.
- R2-streamed Stockfish WASMs share the document origin under `COOP: same-origin`, `COEP: credentialless`, and `CORP: same-origin`.

If you ever deploy `apps/web` separately on **Cloudflare Pages**:
1. Build command: `pnpm --filter @repo/web build` · Output directory: `apps/web/dist`
2. Set `VITE_API_URL=https://live-chess.hun-wrk0966.workers.dev` in Pages build env.
3. Set `APP_URL=https://<your-pages-domain>.pages.dev` (and `TRUSTED_ORIGINS` if multiple origins) in `apps/api/wrangler.jsonc`.
4. `apps/web/public/_headers` already includes CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and COOP/COEP/CORP.

## 3. Secrets & Local Development

Never commit secrets. Always pass `CLOUDFLARE_ACCOUNT_ID` when running Wrangler:

```bash
# Local dev secrets (apps/api/.dev.vars, gitignored)
cp apps/api/.dev.vars.example apps/api/.dev.vars

# Set/rotate production Better Auth secret
openssl rand -hex 32 | CLOUDFLARE_ACCOUNT_ID=7be15ff3754d5ce069e4358d52514684 \
  pnpm --filter api exec wrangler secret put BETTER_AUTH_SECRET
```

### Migrating legacy local `data/livechess.db` to D1 (optional)

If you have historical local games in `data/livechess.db`:
```bash
sqlite3 data/livechess.db ".dump games chesscom_profiles chesscom_archives chesscom_games opening_progress blunder_drills weakness_scans" \
  | grep "^INSERT" > /tmp/legacy-import.sql
# Review /tmp/legacy-import.sql, then apply to local or remote D1:
CLOUDFLARE_ACCOUNT_ID=7be15ff3754d5ce069e4358d52514684 \
  pnpm --filter api exec wrangler d1 execute live-chess-db --remote --file=/tmp/legacy-import.sql
rm -f /tmp/legacy-import.sql
```

## 4. Database Migrations & Rollback (D1 Time Travel)

```bash
# List migration status
CLOUDFLARE_ACCOUNT_ID=7be15ff3754d5ce069e4358d52514684 \
  pnpm --filter api exec wrangler d1 migrations list live-chess-db --remote

# Apply forward migrations (always before deploying Worker code)
CLOUDFLARE_ACCOUNT_ID=7be15ff3754d5ce069e4358d52514684 \
  pnpm --filter api exec wrangler d1 migrations apply live-chess-db --remote

# Emergency Worker rollback
CLOUDFLARE_ACCOUNT_ID=7be15ff3754d5ce069e4358d52514684 \
  pnpm --filter api exec wrangler rollback

# Emergency D1 rollback via Time Travel
CLOUDFLARE_ACCOUNT_ID=7be15ff3754d5ce069e4358d52514684 \
  pnpm --filter api exec wrangler d1 time-travel info live-chess-db
CLOUDFLARE_ACCOUNT_ID=7be15ff3754d5ce069e4358d52514684 \
  pnpm --filter api exec wrangler d1 time-travel restore live-chess-db --timestamp=<ISO-TIMESTAMP-BEFORE-INCIDENT>
```

After any D1 Time Travel restore, immediately roll back the Worker version to match the restored schema.

## 5. Verification & Quality Commands

```bash
pnpm typecheck          # Strict TypeScript across all workspaces
pnpm lint               # oxlint
pnpm format:check       # oxfmt
pnpm test               # Vitest (schemas + @cloudflare/vitest-plugin Miniflare D1 API tests)
pnpm build              # Production Vite build
pnpm e2e                # Playwright smoke suite
pnpm security:secrets   # secretlint scan
pnpm security:semgrep   # Semgrep (if installed locally or in CI)
pnpm security:gitleaks  # Gitleaks (if installed locally or in CI)
```

## 6. Post-Deploy Smoke Checks

1. `curl -fsS -i https://live-chess.hun-wrk0966.workers.dev/api/health` — verify `200`, `db: true`, `X-Request-Id`, `Content-Security-Policy`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: credentialless`.
2. `curl -fsS -o /dev/null -D - https://live-chess.hun-wrk0966.workers.dev/engine/stockfish-19-lite-single.wasm` — verify `200`, `application/wasm`.
3. `curl -fsS -o /dev/null -D - --max-time 10 https://live-chess.hun-wrk0966.workers.dev/engine/stockfish-19.wasm` — verify `200`, `application/wasm`, `99076105` bytes from R2.
4. `curl -fsS -I https://live-chess.hun-wrk0966.workers.dev/assets/photo_2026-12-28_20-30-25.jpg` — verify `content-type: text/html` (personal photos excluded).
5. Verify unauthenticated `GET /api/games` returns `401` and foreign `Origin` returns `403`.
