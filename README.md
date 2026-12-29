# ♛ Live Chess — Analyze · Train · Climb

A local-first chess studio for your PC: analyze games with **Stockfish 19 (full NNUE, multi-threaded WASM)**, train against **Elo-band bots**, build any position in a **custom setup editor**, and keep every game in a local **SQLite history** with **Better Auth anonymous accounts**. App-like, mobile-responsive, installable as a PWA. Nothing leaves your machine.

> 📄 **Full project report** — goals, features, how everything is built, verification evidence, decisions log, known limits and the roadmap: [`REPORT.md`](./REPORT.md)
>
> Design reference (look & feel only): `design/mockups/` (captured from the separate ET-Chess project). The Live Chess emblem, name and UI are original.

---

## Quick start

Requirements: **Node.js 22+** (tested on v24) and npm.

```bash
npm install

# Option A — production build served by one local process (recommended)
npm run build
npm start
# → http://localhost:8787  (UI + API + engine on one port)

# Option B — development (hot reload)
npm run dev
# → UI  http://localhost:5173   API http://localhost:8787
```

Open **http://localhost:8787** (production) or **http://localhost:5173** (dev) in Chrome / Edge / Safari / Firefox.

- The engine loads once (≈95 MB WASM, cached by the browser); look for **“Stockfish 19 · 7 threads”** in the header.
- On a phone/tablet on the same Wi-Fi, open `http://<your-PC-IP>:8787` (prod) — the layout switches to an app-style bottom-tab UI. PWA installation is available on `localhost`/HTTPS.
- First run creates `data/livechess.db` (SQLite) and an anonymous Better Auth session automatically.

### Other scripts

| Script | What it does |
| --- | --- |
| `npm run typecheck` | TypeScript check (client + server) |
| `npm run sounds` | Re-synthesizes the original sound set into `public/sounds/*.wav` |
| `npm run icons` | Re-rasterizes `public/logo.svg` into PWA/favicon icons |

---

## Features

### 1. Analyze — PGN / FEN / EPD
- Paste a PGN, a FEN (or 4-field EPD), or upload a `.pgn` file. There's a **Try an example** button (Morphy's Opera Game).
- Full-game review: every position is evaluated with Stockfish at your chosen depth (`Fast 12`, `Balanced 14`, `Deep 17`), cached in IndexedDB so re-opening a game is instant.
- **Eval bar** (win-probability based), **best-move arrow**, **top-3 engine lines** with scores and PV in SAN, **move grading** (Best / Excellent / Good / Inaccuracy / Mistake / Blunder), **accuracy %** per player, **critical moments**, and **ECO opening detection** (3,865 named openings bundled).
- Browse moves with the move list, on-screen controls, or ← / → keys. Finished analyses save to History automatically.
- Deep links: `/analyze?fen=<FEN>`, `/analyze?game=<id>`.

### 2. Train — Elo-band bot
Pick a band (16 bands from **400–500** up to **2200+**), pick White / Black / Random, and play an untimed game against a Stockfish bot tuned to that band.

**How the bot works (“sparse-blunder” policy)**

1. Stockfish 19 evaluates the position at full strength with `MultiPV 6` at depth 14.
2. Each candidate move gets a **win%-loss** relative to the best move (Lichess win-probability model).
3. The band defines how often the bot rolls each tier; the policy then picks the closest available candidate in that tier's loss window:

| Tier | Win% loss window | 400–500 | 800–900 | 1000–1100 | 1400–1500 | 2000–2200 | 2200+ |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Best (engine top move) | 0–0.5 | 30% | 52% | 64% | 84% | 95.5% | 97% |
| Solid (excellent/good) | 0.5–5 | 22% | 23% | 21% | 12% | 3.6% | 2.5% |
| Inaccuracy | 5–10 | 18% | 13% | 9% | 3% | 0.65% | 0.4% |
| Mistake | 10–20 | 15% | 8% | 4% | 0.8% | 0.2% | 0.08% |
| Blunder | 20–55 | 15% | 4% | 2% | 0.2% | 0.05% | 0.02% |

Every band is designed for **75%+ accuracy** (the in-app label shows the expected per-move accuracy from the table: 75% at 400–500, 88% at 800–900, 93% at 1000–1100, ~100% at 2200+). Because most moves are the engine's top choice, **your mistakes get punished immediately** — you win by staying accurate until the bot's band-tuned slip appears, then converting. In sharp positions where no candidate falls inside the rolled window, the policy degrades gracefully to the nearest move instead of playing something absurd.

- Live **bot accuracy** meter, and a note for every bot move (e.g. “Bot played Be7 · inaccuracy · 79% acc”).
- **Hint** (Stockfish top move + line), **Takeback** (free rollback to your previous turn), **Resign**.
- Automatic **post-game review**: result modal with both accuracy rings, then saved to History as PGN + full move report. Rematch / Change band / Full review from the modal.

> The Elo label is a behavioural profile (error frequency + severity), not a FIDE rating guarantee.

### 3. Setup — custom position editor
- Place any piece with the palette (or pick up an existing piece with the pipette), right-click / Eraser to remove, Clear board, Starting position, Flip.
- Side to move, castling rights (only offered when king + rook are on home squares).
- Live validation: one king each, no pawns on rank 1/8, max 8 pawns, side not to move may not be in check, side to move must have legal moves.
- Outputs a canonical FEN with Copy, **Analyze position** (opens the analyzer on that FEN) and **Play vs bot** (starts a training game from that position after you pick band & color; works for either side to move).

### 4. Home, History & Settings
- **Home**: greeting, session stats (saved games, average accuracy + trend, training games, blunders per game), quick actions, recent activity, suggested session for your last band.
- **History**: all saved training games and analyses, filterable, with accuracy summary, delete (inline confirm), and Review (opens the saved report instantly, including a full re-navigation of moves and engine lines).
- **Settings**: Better Auth account card (anonymous guest → optional email+password upgrade or sign-in), sound toggle, engine card (build, threads, hash, isolation, analysis depth), delete all history, about/credits.

---

## Tech stack & architecture

| Layer | Choice |
| --- | --- |
| UI | Vite 8, React 19, TypeScript, Tailwind CSS v4, lucide-react, Inter (bundled) |
| Routing | react-router-dom (SPA) |
| Chess rules | chess.js 1.4 |
| Engine | Stockfish 19 WASM NNUE (`stockfish` 19.0.2 build): full **multi-threaded** build when cross-origin isolated, full single-thread fallback; lite build bundled as a last-resort asset |
| Engine runtime | Web Worker (`src/engine/engine.ts`), FIFO job queue, MultiPV, IndexedDB eval cache (`src/engine/cache.ts`) |
| Server | Hono + `@hono/node-server` (Node), serves API + built SPA in production |
| Auth | Better Auth 1.7 with the **anonymous plugin** (guest sessions, `onLinkAccount` migrates games on upgrade) + email/password |
| Storage | SQLite via `better-sqlite3` at `data/livechess.db` (Better Auth tables + `games` table) |
| PWA | `public/manifest.webmanifest`, hand-written `public/sw.js` (shell + pieces + sounds cached; engine WASM left to HTTP cache), icons rasterized with sharp |

```
Live Chess/
├─ public/
│  ├─ engine/            Stockfish 19 WASM builds (full MT, full ST, lite ST) + GPL license
│  ├─ pieces/            cburnett piece set (12 SVGs, via lichess-org/lila)
│  ├─ sounds/            move, capture, castle, check, promote, end, illegal, start (synthesized)
│  ├─ icons/             PWA + favicons
│  ├─ logo.svg           original Live Chess mark (crown + pulse)
│  ├─ manifest.webmanifest, sw.js
├─ scripts/              make-sounds.mjs, make-icons.mjs
├─ server/
│  ├─ index.ts           Hono app: security headers, /api/auth/*, /api/games CRUD, static hosting
│  ├─ auth.ts            Better Auth config (anonymous plugin, link migration, secret persistence)
│  └─ db.ts              SQLite connection + games schema
├─ src/
│  ├─ engine/            engine.ts, cache.ts, analysis.ts, bot.ts, metrics.ts, chess-utils.ts
│  ├─ context/           Engine, Settings, Auth, Games, Toast providers
│  ├─ components/        Board, EvalBar, MoveList, ReportView, Shell, Logo, common UI
│  ├─ pages/             Home, Analyze, Train, Setup, History, Settings
│  ├─ lib/               api, auth-client, sounds, utils
│  └─ data/openings.json 3,865 ECO openings (lichess-org/chess-openings)
├─ design/mockups/       reference mockups (not used at runtime)
└─ data/                 SQLite DB + auth secret (git-ignored, created at runtime)
```

### Cross-origin isolation (why threads work)
Multi-threaded WASM needs `SharedArrayBuffer`, which requires:
`Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`.
Both the Vite dev server (`vite.config.ts`) and the Hono server (`server/index.ts`) send these headers. If they are ever missing, the app automatically falls back to the full single-threaded engine. Settings → Engine shows the current state (threads + isolation).

### API surface
| Method & path | Purpose |
| --- | --- |
| `GET /api/health` | liveness |
| `* /api/auth/*` | Better Auth (anonymous sign-in, sign-up, sign-in, session, sign-out) |
| `GET /api/games` | list current user's games (newest first, up to 200) |
| `POST /api/games` | save a training game or analysis report (summary JSON ≤ 900 KB) |
| `GET /api/games/:id` | load one game including PGN + summary |
| `PATCH /api/games/:id` | rename |
| `DELETE /api/games/:id` | delete |

All `/api/games` routes require the session cookie and scope queries by `user_id`.

---

## Verification done

Tested end-to-end in headless Chrome against the production server (`npm run build && npm start`):

- Engine: `Stockfish 19 WASM Multithreaded`, full NNUE, 7 threads, cross-origin isolated.
- Analyze: loaded the example PGN; 34 positions analyzed at depth 14 in ~18 s; report (97.2% / 88.3% accuracy, Philidor Defense, critical moments), engine tab (eval, best move, top-3 lines, nodes), auto-save, History entry, review re-open.
- Train: band 800–900 game (user White) — move input, bot replies, live accuracy/notes, Hint, Takeback, Resign → review modal → Full review; custom-position game with user as Black (bot moves first); checkmate game (“You won!”, saved 1-0); pawn promotion picker + `e8=Q+`.
- Setup: validation errors (missing king), custom FEN, “Play vs bot” hand-off, FEN deep-link analysis.
- Accounts: anonymous session auto-created; email/password upgrade links the account and migrates the guest's games (`onLinkAccount`); session survives reload.
- Mobile (390×844, touch): Home, Train setup/playing, Setup, History, Settings, Analyze input/loaded/report — zero horizontal overflow, zero console errors.

## Licenses & credits
- **Stockfish** — GPL-3.0 (see `public/engine/LICENSE-Stockfish.txt`); WASM builds via `stockfish` npm (nmrugg/stockfish.js).
- **cburnett** pieces by Colin M. L. Burnett (via lichess-org/lila).
- **chess-openings** by lichess-org (CC0).
- **chess.js** (BSD-2-Clause), **Better Auth** (MIT), **Hono** (MIT), **React**, **Vite**, **Tailwind CSS**, **lucide-react**, **Inter** (OFL).
- Sounds and the Live Chess logo were generated locally by scripts in this repo.

## Not included / next steps
- Screenshot/image import (explicitly deferred).
- Automated Elo calibration games (self-play harness) — the band table above can be tuned in `src/engine/bot.ts`.
- Cloudflare deployment (the Hono server + SQLite map cleanly onto Workers + D1; engine/public assets are static).
