# Live Chess — Full Project Report

**Project:** Live Chess (Analyze · Train · Climb) — personal, local-first chess analysis & Elo-band training studio
**Location:** `/Users/hunwork/Documents/Work/Live Chess`
**Date of this report:** 28 December 2026
**Status at time of writing:** v1 feature-complete and verified; **all local servers stopped** (ports 8787 and 5173 are free); production build in `dist/` is current; database reset for a clean first run (`data/` removed — the SQLite schema, auth secret and a fresh guest account are created automatically on next start).

---

## 1. Executive summary

Live Chess is a browser-based chess studio that runs entirely on your own PC. You open it at `http://localhost:8787` (or `:5173` in dev mode) and get four tools in one app-style UI:

1. **Analyzer** — paste a PGN, FEN/EPD or upload a `.pgn`; Stockfish 19 reviews every move with accuracy %, move grading, critical moments, eval bar, best-move arrow and top engine lines.
2. **Elo-band training** — play a game against Stockfish tuned to a chosen rating band (400–500 up to 2200+). The bot plays mostly the best move at full strength and slips at a band-controlled rate, so you are punished for every mistake but can win by staying accurate until its realistic error arrives. Every game is auto-reviewed and saved.
3. **Custom setup** — build any legal position on the board (place/erase pieces, side to move, castling rights), then analyze it or play it against the bot.
4. **History & account** — every finished session is saved in a local SQLite database under an automatic Better Auth anonymous account (upgradeable to email + password; your history migrates with you).

The whole thing is free, offline-capable (PWA shell), and phone-friendly. Nothing is uploaded. No card, no cloud, no external service is required.

**The core goal:** a dedicated training lab to take the owner from beginner level to **1000+ Elo** (and beyond) by combining (a) honest game review and (b) sparring partners whose strength can be tuned to a target band, with full post-game feedback.

---

## 2. Why this exists — goals & principles

### 2.1 Personal goal
Become a dedicated chess player and push past **1000 Elo** by training deliberately:
- see every mistake in your own games, graded and explained;
- practise against opposition that is close to your target level, not a random weak bot or an unbeatable engine;
- measure progress over time (accuracy trend, blunders per game, performance against bands).

### 2.2 Product principles (agreed during planning)
| Decision | Choice | Reason |
| --- | --- | --- |
| Scope | Analyzer + Elo-band training + custom setup + history | Everything needed for the personal training loop; nothing else |
| Images / screenshots | **Deferred** (explicitly dropped for v1, possible later) | Highest complexity (board detection + piece recognition + correction UI), not needed to start training |
| Hosting | **Local on this PC** (Node server + browser engine) | Free, private, uses the full CPU |
| Cost | Zero — no paid services, no cards | Personal project |
| Accounts | **Better Auth anonymous accounts** + local storage | Zero-friction start, persistence, upgrade path |
| Look | Dark-only, teal/emerald accents, sidebar on desktop, bottom tabs on mobile, app-like | Inspired by the owner's separate ET-Chess mockups, but a **separate brand** |
| Board & pieces | chess.com-style green board, cburnett pieces, synthesized chess sounds | Familiar, readable, licence-clean |
| Branding | Original **Live Chess** name + crown/pulse emblem (SVG) | ET-Chess and Live Chess are separate products |
| PWA | Manifest + service worker + icons, installable | Use it like an app on desktop and phone |
| Engine | **Stockfish 19 full NNUE** WASM in a Web Worker, multi-threaded | Strongest free engine, runs on the user's CPU, no server compute |

### 2.3 Non-goals for now
Online multiplayer, cloud sync/leaderboards, ChessBase/SCID proprietary formats, image/photo import, native mobile store apps, monetisation.

---

## 3. What Live Chess does (feature walkthrough)

### 3.1 Home (`/`)
- Time-aware greeting with the guest/member name, date, and a hero panel with a decorative tactical board (Morphy's Opera Game mate-in-1) plus "Best move Rd8#" / "+M1" chips.
- Primary CTAs: **Start training vs {last band}** and **Analyze a game**.
- **Stat cards**: Saved games (training vs analysis split), Avg accuracy with trend vs earlier games, Training games, Blunders per game.
- **Quick actions**: Analyze a game, Elo-band training, Custom setup.
- **Recent activity** (last 4 sessions, opens a saved review) and a **Suggested session** card showing the current band's description, expected accuracy and tier distribution with a Start button.

### 3.2 Analyze (`/analyze`)
**Input**
- Tabs: **PGN game** or **FEN / EPD** (EPD operations after the 4th field are ignored; counters default to `0 1`).
- Textarea, `.pgn` upload (reads and analyses immediately), and **Try an example** (Morphy vs Duke Karl & Count Isouard, Paris 1858, 33 plies).
- Friendly validation errors for bad PGN/FEN. Multiple-game PGNs: first game is parsed.
- Deep links: `/analyze?fen=<FEN>` (from Setup or bookmarks) and `/analyze?game=<id>` (saved games, with the stored report restored without recomputation).

**Review engine**
- On load, the game is analysed sequentially: start position + after every move = **N+1 unique positions** (each position serves as "after" for one move and "before" for the next, so nothing is evaluated twice).
- Depth is user-selectable in Settings: **Fast 12 / Balanced 14 (default) / Deep 17**.
- Evaluations are cached in IndexedDB (`livechess-engine-cache` → store `evals`, key = `sf19-v1|FEN|mpvN|dD`), so re-opening a reviewed game is instant.
- While reviewing, a progress bar shows `done/total`; results stream into the report when finished.
- Cancellation-safe: starting a new analysis, resetting, changing route, or unmounting cancels the run and stops the engine.

**Board & panel**
- Board with coordinates, last-move highlight, check highlight, eval bar (white win probability, smooth animation, score label), best-move arrow (toggleable), and flip board.
- Player rows show names from PGN headers and per-side accuracy once the review is done ("reviewing…" before).
- Controls: first / previous / next / last, "Start position" / "Move 12 · 12/33"; ← and → keys navigate.
- Three side-panel tabs:
  - **Moves** — opening banner (ECO + name), two-column move list with classification badges, click to jump, current move highlighted and auto-scrolled.
  - **Engine** — evaluation summary (score white-POV, win% split), **Best move** card (SAN + score + depth), **top 3 lines** with scores and PV converted to SAN, "this move" card (SAN, win% lost, accuracy), and depth/nodes/lines tiles. Live preview uses MultiPV 3 at `min(18, depth+1)`.
  - **Report** — accuracy rings for White/Black, "move quality" table (Best / Excellent / Good / Inaccuracy / Mistake / Blunder counts per side), **critical moments** (top mistakes/blunders by win% lost, with the best alternative, click to jump), opening chip, depth and move count. In position mode it explains the report needs a full game.

**Grading model** (Lichess-style win probability, `src/engine/metrics.ts`)
- Win% for side to move: `50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)`; mate scores map to 100/0; king-captured/checkmate terminal positions are handled explicitly (`mate 0` = side to move is mated → 0).
- Move loss = win% before the move (mover's POV) − win% after the move (mover's POV).
- Per-move accuracy = `clamp(103.1668 * exp(-0.04354 * loss) − 3.1669, 0, 100)`; a move that is the engine's top choice (or loses < 0.5 win%) counts as 100.
- Classification thresholds (win% loss): **Best** = engine best move or < 0.5; **Excellent** < 2; **Good** < 5; **Inaccuracy** < 10; **Mistake** < 20; **Blunder** ≥ 20.
- Player accuracy = mean of their per-move accuracies; also tracked: average loss and per-class counts.
- **Opening detection**: 3,865 named openings (ECO) from `lichess-org/chess-openings` bundled as `src/data/openings.json`; longest SAN-prefix match.
- **Key moments**: up to 4 mistake/blunder moves sorted by loss, then shown in game order.

**Top toolbar**: title, result chip, Saved chip, opening/line, Copy PGN, Download PGN, New analysis.

### 3.3 Train — Elo-band bot (`/train`)
**Setup screen**
- Explanation of the band-bot idea in three steps.
- Custom-position card when arriving from Setup (mini board preview, "Use standard starting position" option).
- **16 band tiles**: 400–500, 500–600, …, 1500–1600, 1600–1800, 1800–2000, 2000–2200, 2200+. Selecting one reveals its tagline, description, expected accuracy chip and the tier distribution (Mini bar + legend).
- **Play as**: White / Random / Black.
- Session summary card + **Start training** (disabled until the engine is ready, shows loading state).
- Tips card (hint, free takebacks, auto review) on desktop.

**Game screen**
- Board oriented to the user, no clock, no eval bar / arrows (no spoilers). Player rows: bot (top) with live accuracy or expected accuracy, you (bottom) with color and ply count; "to play" / "thinking" chips.
- **Moves**: click a piece (legal dots appear), click destination; or drag. Promotion opens a picker with Q/R/B/N. Illegal attempts play a muted sound. Last move highlighted, check highlighted.
- **Bot turn**: Stockfish evaluates with MultiPV 6 at depth 14, the band policy chooses a move, and the move is applied with a minimum 420 ms "thinking" delay so it feels natural.
- **Side panel**: session status ("Your move" / "Bot 800–900 is thinking…" / result), band info, live **Bot accuracy** tile, and a note on the bot's last move, e.g. *"Bot played Be7 · inaccuracy · 79% acc"* (shows the rolled tier when the actual move had to degrade, e.g. *"solid (rolled inaccuracy)"*).
- **Action bar**: **Hint** (depth `min(18, depth+2)`, MultiPV 1 → SAN + score + 8-ply line, arrow overlay, dismissible; counts hints used), **Takeback** (free; rolls the game back to your previous turn and trims bot stats), **Resign**, **Change band**.
- **Moves list** (live, auto-scrolling).
- **Result handling**: checkmate, stalemate, insufficient material, threefold repetition, fifty-move rule, or resignation. A result modal appears: "You won!" / "You lost" / "Draw" / "You resigned" with reason, band, move count; while review runs it shows a grading progress bar; once done it shows **both accuracy rings**, opening name, hints used, plies played. Actions: **Rematch** (same band/color/start position), **Full review** (enabled once saved; opens `/analyze?game=<id>`), **Change band**, Close.
- **Persistence**: PGN headers (`Event: Live Chess Training`, `White/Black: You / Band Bot <band>`, `Result`, `Termination`, date), full report summary JSON saved through `POST /api/games`. Side panel after the game also offers Summary, Rematch and an inline **Show move report** (`ReportView`).

**The Elo-band bot policy** (`src/engine/bot.ts`) — see §4 for the full explanation.

### 3.4 Setup — custom position editor (`/setup`)
- Board editor with coordinates and flip; **Piece palette**: white and black K/Q/R/B/N/P (selected piece gets an emerald ring), **Eraser** toggle, **Clear board**, **Starting position**.
- Interaction: selected piece + click empty square places; click same piece again removes; right-click erases; with nothing selected, clicking a piece on the board picks it up (pipette).
- **Position settings**: side to move (White/Black); castling rights K/Q/k/q as toggles that are automatically disabled and stripped when the king/rook are not on their home squares.
- **Validation** (live): exactly one king per side, no pawns on rank 1/8, max 8 pawns per side, the side that just moved must not be in check (tested by constructing the position with the opposite side to move), and the side to move must not be checkmated/stalemated/have no legal moves. Green "Legal position · N pieces · X to move [· check!]" banner or red error list.
- **FEN card**: live canonical FEN, Copy button, **Play vs bot** (navigates to `/train` with the FEN as router state) and **Analyze position** (`/analyze?fen=…`).

### 3.5 History (`/history`)
- Filters: All / Training / Analysis with counts; Refresh; newest first.
- Rows: type icon, title, band chip, result, "Training game / Game analysis", color played, opening name, relative time, accuracy line ("You 84% · Bot 91%" or "White 88% · Black 79%"), truncated for large lists (max 200 loaded).
- Actions: inline-confirm **Delete** (DB delete) and **Review/Open** → `/analyze?game=<id>`; report is restored from the stored summary instantly.
- Empty states for no games and for offline/unreachable server.

### 3.6 Settings (`/settings`)
- **Account**: shows the Better Auth user (anonymous guest or member). Guest can create a full account (name, email, password ≥ 8) or sign in; linking migrates saved games. Member view shows email, join date, saved game count and Sign out. Offline notice if the local server is not running.
- **Board sounds** toggle (persisted).
- **Engine**: status chip, build name, threads, hash, cross-origin isolation state, error + retry, **Analysis depth** segmented control (Fast / Balanced / Deep).
- **Your data**: "Delete all history" with inline confirmation.
- **About**: credits and licences.

### 3.7 PWA, mobile & sounds
- **Mobile (≤ 1023px)**: compact top bar (logo, compact engine chip, sound toggle, avatar), fixed **bottom tab bar** (Home, Analyze, Train, Setup, History) with safe-area padding, single-column stacking on every page, 44px+ touch targets, `viewport-fit=cover`, `theme-color`, apple touch icon, `apple-mobile-web-app-capable`. Tested at 390×844 with touch: no horizontal overflow on any page.
- **PWA**: `public/manifest.webmanifest` (standalone, dark theme, 192/512 + maskable icons) and `public/sw.js` (precaches the app shell, pieces, sounds, icons; network-first navigation fallback to cached `index.html`; skips `/api/`, `/engine/` and range requests). Registered only in production builds.
- **Sounds**: eight original WAV files synthesized by `scripts/make-sounds.mjs` (layered filtered noise + damped sine "wooden clicks"): `move`, `capture`, `castle`, `check`, `promote`, `end`, `illegal`, `start`. Played through Web Audio with preloading and unlocking on first gesture; toggled in Settings / top bar. Mapping: promotion → promote; check → check; castling → castle; capture → capture; else move.

---

## 4. The Elo-band bot — full explanation

### 4.1 Idea
A normal low-strength engine setting (Stockfish `Skill Level` / `UCI_LimitStrength`) weakens play in ways that are hard to interpret; a full-strength engine is unbeatable. The band bot instead keeps **Stockfish at full strength** and injects **calibrated, controlled errors**:

1. Ask Stockfish for the **top 6 moves** (`MultiPV 6`, depth 14, 128 MB hash, full NNUE, multi-threaded).
2. Convert each candidate's score to a win probability (same model as the analyzer) and compute its **win%-loss vs. the best move**.
3. The band defines a probability distribution over five tiers; roll a tier for this move.
4. Play the candidate in that tier's loss window (the engine's top move for `best`; otherwise a random candidate whose loss falls in the window ±0.25).
5. If no candidate exists in the rolled window (sharp/"only move" positions), play the candidate **closest** to the window. If the position has only one legal/usable move, it simply plays it.

Because the best move is chosen most of the time (and all "solid" moves are within 5 win% of best), the bot **punishes your errors immediately** — if you hang a piece, taking it is the top move and is played with high probability. You win by playing accurately and capitalising when its band-tuned slip arrives.

### 4.2 Tier definitions
| Tier | Win%-loss window | Typical per-move accuracy used for labels | Quality label shown in review |
| --- | --- | --- | --- |
| Best | 0 – 0.5 | 100% | ★ Best |
| Solid | 0.5 – 5 | 92% | ! Excellent / ✓ Good |
| Inaccuracy | 5 – 10 | 76% | ?! Inaccuracy |
| Mistake | 10 – 20 | 52% | ? Mistake |
| Blunder | 20 – 55 | 24% | ?? Blunder |

### 4.3 Band table (`ELO_BANDS` in `src/engine/bot.ts`)
Probabilities are Best / Solid / Inaccuracy / Mistake / Blunder. "Expected accuracy" is the model estimate `Σ p(tier) × typical accuracy(tier)`, rounded; it is shown in the UI everywhere (band tiles, session card, in-game status, Home card).

| Band | Tagline | Best | Solid | Inacc. | Mistake | Blunder | Expected acc. |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 400–500 | Learning the pieces | 30% | 22% | 18% | 15% | 15% | 75% |
| 500–600 | Finding captures | 35% | 22% | 18% | 14% | 11% | 79% |
| 600–700 | One-move threats | 40% | 23% | 17% | 12% | 8% | 82% |
| 700–800 | Rising beginner | 46% | 23% | 15% | 10% | 6% | 85% |
| 800–900 | Club beginner | 52% | 23% | 13% | 8% | 4% | 88% |
| 900–1000 | Sharpening tactics | 58% | 22% | 11% | 6% | 3% | 90% |
| 1000–1100 | Breaking 1000 | 64% | 21% | 9% | 4% | 2% | 93% |
| 1100–1200 | Club regular | 70% | 19% | 7% | 3% | 1% | 95% |
| 1200–1300 | Solid club player | 76% | 16% | 5% | 2% | 1% | 96% |
| 1300–1400 | Tournament improver | 80% | 14% | 4% | 1.5% | 0.5% | 97% |
| 1400–1500 | Strong club | 84% | 12% | 3% | 0.8% | 0.2% | 98% |
| 1500–1600 | Expert track | 87% | 10% | 2.2% | 0.6% | 0.2% | 98% |
| 1600–1800 | Serious competitor | 90% | 8% | 1.5% | 0.4% | 0.1% | 99% |
| 1800–2000 | Master track | 93% | 5.5% | 1.1% | 0.3% | 0.1% | 99% |
| 2000–2200 | Near engine | 95.5% | 3.6% | 0.7% | 0.2% | 0.1% | 99% |
| 2200+ | Engine prime | 97% | 2.5% | 0.4% | 0.1% | 0.02% | 100% |

Every band clears the stated **75%+ accuracy** design floor (lowest is 75% at 400–500); the average is far above it because even non-best tiers keep close to the top moves. 1000–1100 (default) is 93% expected; 800–900 is 88%.

### 4.4 In-game transparency and post-game consistency
- After each bot move the UI records: rolled tier, actual tier (after picking the closest candidate), win%-loss, and a live per-move accuracy (100 if the played move is the engine's top or loss < 0.5, else `accuracyFromLoss`). The "Bot accuracy so far" tile is the running mean of those.
- After the game, the analyzer re-grades every move independently from before/after evaluations. Because the two pipelines evaluate slightly different things (candidate loss from the bot's MultiPV search vs. actual before/after search results), the report accuracy can differ by a few tenths of a percent from the live meter (observed: live 100% vs. report 96.8% for a single reply). The report is the authoritative number.

### 4.5 What "Elo" means here (honest caveat)
The band is a **behavioural profile** — error frequency and error size — tuned to feel plausibly like the labelled strength. It has **not** been verified against human ratings or FIDE; it has not yet been run through an automated self-play calibration harness. Expect low bands to feel sharper than a typical human of that rating between slips, and to feel human when a real slip lands. Calibration is the top recommended next step (§9).

---

## 5. How it is built

### 5.1 Stack (installed versions)
| Layer | Technology |
| --- | --- |
| Runtime | Node.js v24.22.3, npm 11.19.1 |
| UI | React 19.3.1, react-dom 19.3.1, react-router-dom 7.18.8, lucide-react 0.553.0, TypeScript 5.9.3 |
| Build | Vite 8.4.6, @vitejs/plugin-react, Tailwind CSS 4.3.5 (@tailwindcss/vite), tsx 4.23.16, concurrently |
| Chess logic | chess.js 1.4.0 |
| Engine | Stockfish 19.0.2 WASM builds (`stockfish` npm package, nmrugg/stockfish.js) copied into `public/engine/` |
| Server | Hono 4.13.28, @hono/node-server 1.19.20 |
| Auth | better-auth 1.7.32 (anonymous + email/password plugins) |
| Database | better-sqlite3 12.11.1 → `data/livechess.db` (WAL mode) |
| Fonts / assets | @fontsource-variable/inter (bundled), sharp (dev, icon rasterization) |

### 5.2 High-level architecture

```
┌──────────────────────────── Browser (your PC) ────────────────────────────┐
│  React SPA (Vite build)                                                    │
│                                                                            │
│  Pages: Home · Analyze · Train · Setup · History · Settings               │
│     │                                                                      │
│     ├─ contexts: EngineProvider · SettingsProvider · AuthProvider ·       │
│     │            GamesProvider · ToastProvider                            │
│     │                                                                      │
│     ├─ engine/ (pure TS, no React)                                         │
│     │    engine.ts    StockfishEngine: Worker + FIFO queue + UCI parsing  │
│     │    cache.ts     EvalCache: IndexedDB (fen+multipv+depth → eval)      │
│     │    analysis.ts  analyzeGame(): positions → evals → GameSummary      │
│     │    bot.ts       ELO_BANDS, chooseMoveFromEval(), pickBotMove()      │
│     │    metrics.ts   win%, accuracy, classification, score formatting     │
│     │    chess-utils  PV→SAN, openings lookup, sounds, legal helpers       │
│     │                                                                      │
│     └─ components: Board (custom drag/tap), EvalBar, MoveList, ReportView, │
│                    Shell (sidebar + mobile tabs), Logo, common UI         │
│                                                                            │
│  Web Worker: /engine/stockfish-19.js (+ .wasm 94MB, full NNUE, threads)   │
│  HTTP cache + IndexedDB + service worker shell cache                       │
└──────────────────────────────┬────────────────────────────────────────────┘
                               │ /api/* (same origin; Vite proxy in dev)
┌──────────────────────────────▼────────────────────────────────────────────┐
│  Node process (Hono) — "the local server"                                  │
│    • COOP/COEP headers on everything (enables SharedArrayBuffer)          │
│    • /api/auth/*  → Better Auth (anonymous + email/password)               │
│    • /api/games   → CRUD, session-scoped by user_id                        │
│    • production only: serves dist/ (SPA fallback to index.html)           │
│    • SQLite data/livechess.db (Better Auth tables + games)                │
└────────────────────────────────────────────────────────────────────────────┘
```

**The engine does not run on the Node server** — Stockfish runs in a Web Worker inside the browser, using all CPU threads on the same PC. The Node process is only auth, the games API, headers, and static hosting.

### 5.3 Request/data flows

**Engine protocol** (`src/engine/engine.ts`)
- `pickFlavor()`: `full` (multi-threaded, 94 MB) when `crossOriginIsolated && SharedArrayBuffer`, otherwise `single` (full NNUE, single thread). The lite build is bundled as an emergency asset but not auto-selected.
- `start()`: `new Worker(url)` → send `uci` → on `uciok` set `Hash 128`, `Threads min(12, cores−1)` (7 on the 8-core test machine), `MultiPV 1`, send `isready` → resolves on `readyok`.
- `evaluate(fen, { depth | movetime, multipv })`: pushes a job to a FIFO queue; one search at a time; sets MultiPV when changed, `position fen`, `go depth N` / `go movetime`.
- Parses `info` lines (depth, seldepth, multipv, score cp/mate, skipping lower/upper-bound scores, PV as validated UCI moves, nodes/nps/time) keeping the deepest line per MultiPV index; resolves on `bestmove` with sorted lines and metadata.
- `cancelCurrent()` sends `stop` and marks the job cancelled; `clearQueue()` resolves queued jobs as cancelled; unmount/new-analysis paths use these.

**Game analysis flow** (`analyzeGame`)
`steps[]` (from chess.js verbose history, each with before/after FEN, SAN, LAN, from/to) → evaluate `[startFen, ...afterFens]` (terminal positions scored directly as mate 0 / draw 0 without asking the engine) → for each step compute bestWin, afterWin (flipped), loss, isBest, classification, accuracy, scoreAfter, white win% and PV-SAN → aggregate per-player accuracy/loss/counts, opening, key moments → `GameSummary` (`version: 1, depth, opening, accuracy, players, moves[], keyMoments[], analyzedAt`).

**Train flow** (`Train.tsx`)
- `startGame(bandId, colorChoice, startFen?)` builds the `Chess` instance, records refs (color, band, start FEN), resets all state, bumps tokens to invalidate in-flight bot/review work.
- Bot effect: runs when playing, no result, not thinking, engine ready, and it is the bot's turn → token `T` → `pickBotMove` (cache lookup then engine, MultiPV 6/depth 14) → `chooseMoveFromEval` → small delay → check token → apply UCI move, play sound, append move entry with bot metrics, update FEN. Token checks after every await prevent stale moves after new game/undo/unmount.
- Game-over effect watches the FEN: if `chess.isGameOver()` → `finalizeGame(outcome)`: sets result, opens modal, writes PGN headers, generates PGN, runs `analyzeGame` with progress (cancellable by review token), then saves via `saveGame`.
- Takeback: undo until it is the user's turn again (at most back to the start), trim moves, clear hints.
- Hint: evaluate the current FEN at `min(18, depth+2)` with MultiPV 1; only apply if the board is unchanged.

**Auth flow** (`AuthContext` + `server/auth.ts`)
- `authClient.useSession()`; when settled with no session, the client calls `authClient.signIn.anonymous()` once (deduplicated), then refetches. Server anonymous plugin generates a guest name from a themed list ("Swift Knight", "Quiet Queen", …) and a placeholder email.
- Upgrade: `authClient.signUp.email` / `signIn.email` from Settings. Better Auth's `onLinkAccount` fires; we move `games.user_id` from the anonymous user to the new user (`UPDATE games SET user_id = ? WHERE user_id = ?`), so history is preserved. Verified via curl and in the browser.
- Secret: `BETTER_AUTH_SECRET` env or auto-generated once into `data/.auth-secret` (0600). `baseURL` defaults to `http://localhost:8787`; trusted origins include localhost/127.0.0.1 on 8787/5173/4173 + `TRUSTED_ORIGINS` env.

**Games API** (`server/index.ts`)
- `GET /api/games` → latest 200 for the session user, newest first, without PGN body (includes `pgnLen`).
- `POST /api/games` → validates PGN (≤ 400 KB, non-empty), type (`training` | `analysis`), title (≤ 140 chars), summary JSON (≤ 900 KB, silently dropped if unparsable/too large), generates UUID + timestamp.
- `GET/PATCH/DELETE /api/games/:id` → all scoped by `user_id`; 401 without a session; 404 if not owned.
- Other `/api/*` → JSON 404. `/api/health` → `{ok, engine, time}`.

### 5.4 Database schema (`data/livechess.db`)
Better Auth manages `user` (with `isAnonymous`), `session`, `account`, `verification` (created/updated by `getMigrations(auth.options)` at server start). App table:

```sql
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,          -- UUID
  user_id TEXT NOT NULL,        -- Better Auth user id (no FK cascade; migrated on account link)
  type TEXT NOT NULL,           -- 'training' | 'analysis'
  title TEXT NOT NULL,
  pgn TEXT NOT NULL,
  result TEXT,                  -- '1-0' | '0-1' | '1/2-1/2' | '*'
  user_color TEXT,              -- 'w' | 'b' | null
  band_id TEXT,                 -- e.g. '1000-1100'
  band_label TEXT,              -- e.g. '1000–1100'
  summary TEXT,                 -- JSON GameSummary (full move report + report aggregates)
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_games_user_created ON games(user_id, created_at DESC);
```

Storing the complete `GameSummary` makes History → Review instant and offline from the engine; reports are typically 20–60 KB per game. The database is created on first server start; `data/` is git-ignored.

### 5.5 Server & headers
- Hono app; every response gets `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`, `Cross-Origin-Resource-Policy: same-origin` (needed for WASM shared memory / threads).
- `/assets/*`, `/engine/*`, `/pieces/*`, `/sounds/*` get `Cache-Control: public, max-age=31536000, immutable`.
- Production (`--prod` or `NODE_ENV=production`): static `dist/` + SPA fallback; fails fast if `dist/index.html` is missing. Listens on `0.0.0.0:8787` (configurable `PORT`), so a phone on the same Wi-Fi can connect.
- Dev: two processes via `concurrently` — `tsx watch server/index.ts` (8787) and Vite (5173, host enabled, COOP/COEP headers, `/api` proxy to 8787 that rewrites `Origin` to `http://localhost:8787` so Better Auth trusts requests from LAN devices too).

### 5.6 Frontend architecture
- `main.tsx`: `BrowserRouter` → `ToastProvider` → `SettingsProvider` → `EngineProvider` → `AuthProvider` → `GamesProvider` → `App`; registers the service worker in production.
- `EngineProvider`: module-level engine singleton + start promise; exposes `{engine, cache, status, meta, error, retry}`. Loading → ready/error; retry disposes and restarts.
- `SettingsProvider`: localStorage key `livechess.settings.v1` → `{sound: true, depth: 'balanced', lastBandId: '1000-1100', botDepth: 14}`; applies `setSoundEnabled`.
- `GamesProvider`: loads the list when the user becomes available/offline state changes; optimistic prepend on save; delete/rename update local list.
- `Board` (`components/Board.tsx`): presentational + interaction, used in three modes (game, editor, decorative). Parses FEN into 64 squares, CSS grid 8×8, cburnett SVG pieces from `/pieces`, highlights (last move, selected, hint, error), legal destination dots / capture rings, check radial, SVG arrows with computed arrowheads (viewBox 0 0 8 8), coordinates colored per square, pointer-event drag with a fixed-position ghost and pointer capture, tap-click to move, editor click/right-click hooks, `touch-action: none`. Sizing is pure CSS (`aspect-ratio`, container queries for coords) so it is responsive at any width.
- `EvalBar`, `MoveList` (two columns, class badges, auto-scroll, start-position aware), `ReportView` (+ `isFullSummary` guard), `common.tsx` (Spinner, AccuracyRing, ClassBadge, Modal, Segmented, EmptyState, ProgressBar), `Shell` (sidebar, top bar, mobile tabs, EnginePill, Avatar, route titles, audio unlock on first gesture, scroll-to-top).
- Styling: Tailwind v4 `@theme` tokens in `src/index.css` — `bg #050f14` with soft teal radial glows, `surface #0a1b22`, `surface-2 #0e232b`, `surface-3 #13303a`, `line #16303a`, `ink #eaf5f3`, `muted #8ba4ae`, `faint #5b7782`, `primary #00c896`, `primary-2 #2be0b0`, `primary-3 #0b8f6d`, `danger #ff5c61`, `warn #f6b73c`, `info #56a8f5`; Inter Variable; 10–16 px radii; `.card`, `.btn-*`, `.input`, `.chip`, `.glass`, safe-area utilities, animations (fade-up, pop, pulse-soft).

### 5.7 Design & brand
- `/design/mockups/`: reference mockups copied from the separate ET-Chess project (`web-01/02`, `app-01/02`, `admin-01`, `design-system`, `knight-emblem`) plus `live-chess-logo.png` (rendered from our SVG) and the two design docs (`ETChess-SRS.md`, `ETChess-UX-Specification.md`). These are **reference only** — none are bundled or loaded by the app.
- **Original Live Chess mark** (`public/logo.svg`, inlined in `components/Logo.tsx`): emerald gradient rounded tile, white chess crown, emerald heartbeat/pulse cut through it, "live" dot. Wordmark: **Live**Chess (Chess in emerald), tagline "Analyze · Train · Climb".
- Icons generated by `scripts/make-icons.mjs` with sharp: `icon-192`, `icon-512`, `icon-maskable-512` (72% inset on `#06141A`), `apple-touch-icon` 180, favicons 32/16.

### 5.8 Repository layout
```
Live Chess/
├─ REPORT.md                  ← this document
├─ README.md                  ← quick start + feature/tech reference
├─ package.json / package-lock.json / tsconfig.json / vite.config.ts / index.html / .gitignore
├─ design/
│  ├─ mockups/                reference images (not shipped)
│  ├─ ETChess-SRS.md, ETChess-UX-Specification.md
├─ public/
│  ├─ engine/                 stockfish-19.js + .wasm (94 MB, MT), stockfish-19-single.js + .wasm (95 MB),
│  │                          stockfish-19-lite-single.js + .wasm (1.8 MB), LICENSE-Stockfish.txt
│  ├─ pieces/                 wK…bP.svg (12 cburnett pieces)
│  ├─ sounds/                 8 synthesized WAVs
│  ├─ icons/, logo.svg, manifest.webmanifest, sw.js
├─ scripts/                   make-sounds.mjs, make-icons.mjs
├─ server/                    index.ts (202), auth.ts (67), db.ts (31)
├─ src/
│  ├─ App.tsx, main.tsx, index.css
│  ├─ data/openings.json      3,865 openings (~366 KB)
│  ├─ engine/                 engine.ts (301), analysis.ts (261), bot.ts (234), chess-utils.ts (147),
│  │                          metrics.ts (97), cache.ts (75), types.ts (27)
│  ├─ context/                Engine (72), Settings (75), Auth (84), Games (86), Toast (50)
│  ├─ components/             Shell (294), Board (312), common (178), ReportView (145), MoveList (75), Logo (43), EvalBar (33)
│  ├─ lib/                    utils (69), api (78), sounds (83), auth-client (7)
│  └─ pages/                  Home (345), Analyze (882), Train (995), Setup (377), History (212), Settings (354)
├─ data/                      runtime: livechess.db (+ WAL), .auth-secret  (git-ignored)
└─ dist/                      production build (≈196 MB incl. engine copies)
```
Source size: 6,627 lines of TypeScript/TSX/CSS across 35 files (excluding JSON data and generated assets).

### 5.9 Dependencies & licences
- Stockfish (GPL-3.0; build by nmrugg/stockfish.js, based on Chess.com's WASM work; licence copied to `public/engine/LICENSE-Stockfish.txt`).
- cburnett pieces by Colin M. L. Burnett (via lichess-org/lila); lichess-org/chess-openings (CC0); chess.js (BSD-2-Clause); Better Auth, Hono, React, Vite, Tailwind CSS, lucide-react (MIT); Inter (SIL OFL 1.1); sharp (Apache-2.0, dev only).
- Sounds, logo and icons are original and generated inside this repo.

---

## 6. Decisions log (as the project evolved)

1. **Initial idea:** website that accepts screenshot / image / PGN / FEN / "any chess files" and analyses with the best Stockfish. → Scoped down to PGN/FEN/EPD + images deferred; "any file" reduced to the realistic set.
2. **Training mode added:** user picks an Elo range; bot plays realistic best moves from the engine in that range with 75%+ accuracy, punishing mistakes. → Designed and implemented the sparse-blunder band policy (§4).
3. **Custom setup added:** click-to-place pieces (pawn…king, either color) then play vs the bot. → Implemented with full legality validation (§3.4).
4. **Local-first:** runs on the user's PC; browser WASM + Web Worker; no deployment required for now (Cloudflare only a possible future).
5. **Everything free:** no paid APIs, cards or hosting.
6. **Images dropped for v1** (screenshots may be added later).
7. **Better Auth anonymous accounts + storage.**
8. **Look:** borrowed from the owner's ET-Chess mockups (copied into `design/mockups/`); ET-Chess and Live Chess are separate products → original Live Chess logo/emblem, same dark emerald visual language.
9. **Board/pieces/sounds like chess.com:** green board + cburnett pieces + locally synthesized sounds (no proprietary assets copied).
10. **Mobile app-like + PWA-ready**, dark only (no light/dark toggle).
11. **Analyzer depth presets** instead of one fixed depth, balancing speed vs. accuracy on the local machine.
12. **Reports are stored in full** with the game so History review never needs recomputation.

---

## 7. Verification & test evidence

All checks were run in headless **Google Chrome** via Playwright (temporary QA scripts, not part of the app) against the production build served by `npm start` on an 8-core Apple Silicon Mac.

### 7.1 Engine & platform
- `crossOriginIsolated: true`, `SharedArrayBuffer` available, 8 logical cores → engine loaded as **“Stockfish 19 WASM Multithreaded · Full NNUE · 7 threads · Hash 128 MB”**.
- Port 8787 responses include COOP/COEP/CORP headers; `/engine/stockfish-19.wasm` served with range support (206).
- Dev mode (`npm run dev`) verified: Vite 5173 with COOP/COEP, `/api` proxy → Hono 8787, anonymous auth through the proxy, engine loading multi-threaded in the dev page, no console errors.

### 7.2 Analyze
- Example PGN (Morphy, 33 plies): cold analysis at depth 14 finished in **≈17.9–18.3 s** (34 positions, ~0.5 s/position); produced 97.2% / 88.3% accuracy, C41 Philidor Defense, 14 best / 0 blunders for White, 2 mistakes for Black, critical moments 6…Nf6 and 9…b5, auto-save with "Saved" chip.
- Engine tab: eval +0.23, best move e4, three PV lines in SAN, depth 15, nodes in millions; Report tab rendered rings, quality table and critical moments; saved game reopened with the stored report; keyboard/arrow navigation wired.
- FEN deep link (`?fen=…`) analysed as a single position: +1.12, best move d4, top lines, position-mode chips; Moves tab shows a helpful empty state; Report explains it needs a PGN.
- (Two runs of the same example differed by ≈0.8% accuracy on one side due to multi-threaded search non-determinism at fixed depth — expected.)

### 7.3 Train
- Band 800–900, user White: 1. e4 → bot replied 1…e6 (best, 100%); 2. Nf3 → bot 2…Be7 (inaccuracy, 79%; running bot accuracy 89.4%); hint returned “d4 · 3. d4 d5 4. e5 c5 5. c3 Nc6 6. Bd3 Bd7” with arrow overlay; Takeback rolled 4 plies back to 2; Resign → “You resigned”, review completed, saved as 0-1, Full review opened `/analyze?game=…` with 100% (You) vs 96.8% (Bot) and French Defense opening.
- Custom position (`r3k3/8/8/3P4/8/8/8/3QK3 w q - 0 1`) with user as Black: board flipped, bot moved first (Qb3, “solid (rolled inaccuracy)”, 90% acc).
- Mate test (6k1/5ppp/8/8/8/8/8/4R1K1 w): Re8# → “You won!”, saved 1-0, review 100% vs 0%.
- Promotion test (k7/4P3/8/8/8/8/8/4K3 w): e7–e8 → “Promote to” modal → Q → “e8=Q+” then bot Ka7.
- Account linking: anonymous user with a saved game → `sign-up/email` → GET `/api/games` still returns the game (onLinkAccount migration verified via curl and in the UI). Session survives reload; sign-out creates a fresh guest on next load.

### 7.4 Setup
- Clear board → place White K, Black K, White Q, White P, Black R → live FEN `r3k3/8/8/3P4/8/8/8/3QK3 w q - 0 1`, “Legal position · 5 pieces · White to move”, castling `q` kept automatically.
- Error states: “White needs a king.” / “Black needs a king.” shown for incomplete boards; Play vs bot disabled while invalid.
- Setup → Play vs bot hand-off shows the custom-position card on the training setup screen.

### 7.5 Mobile (390×844, DPR 2, touch, mobile UA)
- Visited Home, Train setup, Train playing (tap e2→e4, bot replied e5, 100% acc), Setup, History, Settings, Analyze input, Analyze loaded (example analysed in 18.3 s), Report.
- `scrollWidth === innerWidth` on every page (no horizontal overflow); zero console errors; bottom tabs, safe areas and toasts render correctly.

### 7.6 Final build
- `npm run typecheck` clean; `npm run build` succeeds (JS ≈833 KB / 198 KB gzip, CSS ≈59 KB / 11 KB gzip, plus static assets & engine copies in `dist/`).
- After the last QA pass, one inconsistency was fixed: the Train setup band chip now uses the same `band.expectedAccuracy` as every other screen (previously it used a separate linear estimate). DB was reset, production build regenerated, and the server was stopped.

---

## 8. Bugs found & fixed during the build (for future maintainers)

| Symptom | Cause | Fix |
| --- | --- | --- |
| Analysis stuck at `0/34` forever | The start-analysis effect had a cleanup that cancelled the run whenever its own state (`reviewing`) changed | Removed state-dependent cleanup; cancellation now only via `stopAnalysis()`, unmount effect and `shouldCancel` token |
| History list showed `user_color`, `band_id`, `created_at` | List endpoint returned raw SQLite columns | Mapped rows to the camelCase `GameListItem` shape |
| Initial Vite build failed (`Cannot apply unknown utility class btn`) | Tailwind v4 can't `@apply` a custom class | Expanded shared button rules into each `.btn-*` selector |
| Build failed with `Could not load ../Live%20Chess/src/...` | `new URL(...).pathname` keeps `%20` for the space in the folder name | Use `fileURLToPath(new URL('./src', import.meta.url))` in the alias |
| `newlineChar` type error | chess.js 1.4 uses `newline` | Changed the option name |
| `onLinkAccount` TS error / unsure payload shape | Better Auth 1.7 passes session-shaped objects (`{user, session}`) | Read `anonymousUser.user.id` / `newUser.user.id` with fallback |
| Clicking an already-selected palette piece deselected it, so placing several same pieces failed | Palette button toggled the brush | Palette click always selects that piece; Eraser keeps its toggle |
| Nodes tile always `0k` | `info` nodes were never parsed | Extract `nodes`, `nps`, `time` from info lines |
| Live bot accuracy disagreed with report accuracy | Different computation points (candidate loss vs. before/after eval) | Show live accuracy during play only; report is authoritative; modal now shows report rings + opening instead of mixing both |
| Setup band chip showed a different expected accuracy than the rest of the app | Separate helper `ratingToEstimatedAccuracy` | Removed helper; single source `band.expectedAccuracy` |

---

## 9. Where we stand now

| Area | State |
| --- | --- |
| Analyzer (PGN, FEN/EPD, upload, deep links) | ✅ Done, verified |
| Elo-band training (16 bands, hints, takeback, resign, promotion, mate/draw, auto review, save) | ✅ Done, verified |
| Custom setup editor → analyze / play | ✅ Done, verified |
| History, review restore, delete, Home stats | ✅ Done, verified |
| Anonymous accounts + email/password upgrade + migration | ✅ Done, verified |
| Settings (sound, depth, engine info, clear data) | ✅ Done, verified |
| Mobile layout, sounds, PWA manifest/service worker/icons, original logo | ✅ Done, verified |
| Local server, SQLite, production build, README | ✅ Done |
| Server running now | ⏹ **Stopped** (ports 8787 & 5173 free) |
| Database | Reset — `data/` removed; next start recreates `livechess.db`, `.auth-secret` and a fresh guest account |
| Screenshot import, calibration harness, cloud deploy | ⬜ Not started (deliberately) |

**How to run it again**
```bash
cd "/Users/hunwork/Documents/Work/Live Chess"
npm start                 # production build already in dist/ → http://localhost:8787
# or
npm run dev               # hot reload → http://localhost:5173 (API on 8787)
# after editing code:
npm run build             # typecheck + production bundle
```
At next start the server creates `data/livechess.db` (+ WAL files) and `data/.auth-secret`; all games and accounts live there. Delete the `data/` folder (with the server stopped) to start completely fresh — that is exactly the state right now. For a phone on the same Wi-Fi, open `http://<PC-IP>:8787` (current LAN IP seen during dev: `192.168.1.2`).

---

## 10. Where to next — roadmap

Priorities are ordered by impact on the owner's 1000+ goal vs. effort. (Effort: S = hours, M = 1–3 days, L = a week+.)

### 10.1 Immediate (next session)
1. **Bot calibration harness** — *M*. A Node script using the bundled single-thread engine that plays N games per band against anchor profiles (and vs. itself at adjacent bands), recording score %, ACPL, accuracy and blunder rate. Tune `ELO_BANDS` until each band sits where it should and the expected-accuracy labels match measured values. Update the table in §4.3 and README. This turns "behavioural profile" into a measured claim.
2. **In-game user accuracy** — *S–M*. After each user move, quietly evaluate the resulting position (MultiPV 1, low depth, cached) to compute the user's live accuracy and win% lost for that move, shown only after the move (never as a hint). Makes every move feel graded in real time.
3. **Training polish** — *S*. Record the bot's decision (rolled tier, actual tier, loss, accuracy) as PGN comments or a sidecar in the saved summary so the review can show "bot slipped here" markers; add a "bot slipped" badge on critical moments; rematch-from-review.
4. **Persistence/UI nits** — *S*. Rename games from History (API exists); show "1 move" pluralisation everywhere; add install-app button when `beforeinstallprompt` fires; clear IndexedDB cache button in Settings; cap eval-cache size.
5. **Real opening book handling** — *S*. Label the first plies that match known openings as "Book" instead of Best/Excellent, and skip engine evals for book moves to speed up reviews.

### 10.2 Short term (1–3 weeks)
6. **Puzzle trainer from your own blunders** — *M/L*. From reviewed games, extract positions where the user played a mistake/blunder, store `{fen, best move, played move, source game}` and present a "Find the best move" drill. Spaced repetition queue, engine validates any legal user move ≥ best − small margin. This directly converts review insights into training.
7. **Progress dashboard** — *M*. Rating-over-time chart estimated from training results (e.g., performance vs. band midpoints) and accuracy trend; per-opening accuracy breakdown from saved reports; blunder rate by game phase (opening/middlegame/endgame). Gives the "am I approaching 1000?" signal.
8. **Screenshot import (chess.com / lichess screenshots)** — *M/L*. Workflow: paste or drop screenshot → crop box over the board (remembered per site) → 8×8 square extraction → piece classification (in-browser ONNX/template models for the common themes) → hand off to the Setup editor for confirmation and side-to-move/castling → Analyze / Play vs bot. Keep the confirm step mandatory.
9. **PWA offline-first polish** — *S*. Cache the engine WASM on first successful load (Cache Storage), add an offline indicator, iOS install instructions. Also consider `vite-plugin-pwa` to automate precache manifests.
10. **Deployment option (Cloudflare)** — *M*. Only if wanted: Hono → Workers, SQLite → D1, static assets via Workers Assets/Pages; the engine stays client-side, so no compute cost. Keep `data/` local-first by default.

### 10.3 Later / exploratory
11. **Physical board photos** — needs a vision model (server-side API key) + heavy correction UI; only worth it after screenshot import proves useful.
12. **Tablebase-perfect endgames** — Syzygy ≤ 7 pieces (WASM probe or lichess tablebase API) for exact endgame verdicts and endgame drills.
13. **Opening trainer** — practice your repertoire against the band bot restricted by opening tree; store your lines.
14. **Native Stockfish sidecar (optional)** — a local UCI process for maximum depth/tablebases on the desktop; the WASM path stays the default.
15. **Time-management insights** — parse `%clk` annotations from chess.com/lichess PGNs to flag time-pressure blunders.
16. **Mobile packaging** — Capacitor wrapper or improved PWA install flow; haptics on move; share-sheet screenshot import on Android/iOS.
17. **Play styles for the bot** — aggressive / solid / gambit preferences on top of the band profile (e.g., prefer captures/checks when rolling a blunder) for more human-like opponents.

### 10.4 Risks & mitigations to keep in mind
- **Elo meaning:** labels are heuristics until calibration exists; describe them in-app as "behavioural band".
- **Engine weight:** 94 MB WASM must compile at startup; acceptable on desktop/`localhost`; keep the lite fallback path handy for slow devices and consider a "Lite engine" toggle.
- **Cache growth:** IndexedDB eval cache has no eviction yet (each stored eval is small, but heavy use adds up) — add a cap/clear button.
- **Analysis time at Deep (17):** roughly linear from the measured ~0.5 s/position at depth 14; long games at Deep can take minutes — the progress UI and cancel paths are in place.
- **Local-only security:** auth is for personal data separation on one machine; no rate limiting, no email verification. Do not expose port 8787 to the public internet as-is; if deploying, add HTTPS, real secrets and Cloudflare protections.
- **Backups:** history is a single SQLite file — copy `data/livechess.db` (after stopping the server or using SQLite backup) to keep it safe.

---

## 11. Quick reference

### Commands
| Command | Purpose |
| --- | --- |
| `npm install` | install dependencies |
| `npm run dev` | Vite 5173 + API 8787 (hot reload) |
| `npm run build` | typecheck + production bundle → `dist/` |
| `npm start` | serve `dist/` + API on 8787 |
| `npm run typecheck` | TypeScript only |
| `npm run sounds` | regenerate `public/sounds/*.wav` |
| `npm run icons` | regenerate PWA/favicons from `public/logo.svg` |

### API
| Method & path | Description |
| --- | --- |
| `GET /api/health` | `{ok, engine, time}` |
| `POST /api/auth/sign-in/anonymous` | create anonymous guest + session cookie |
| `POST /api/auth/sign-up/email` | upgrade guest / create member (migrates games) |
| `POST /api/auth/sign-in/email` | sign in |
| `GET /api/auth/get-session` | current session/user |
| `POST /api/auth/sign-out` | sign out |
| `GET /api/games` | list own games (≤200, newest first, no PGN) |
| `POST /api/games` | save `{type,title,pgn,result,userColor,bandId,bandLabel,summary}` |
| `GET /api/games/:id` | load one game (PGN + summary) |
| `PATCH /api/games/:id` | rename (`{title}`) |
| `DELETE /api/games/:id` | delete |

### Where to change things
| Want to… | Edit |
| --- | --- |
| Add/adjust an Elo band or its probabilities | `src/engine/bot.ts` → `SEEDS`, `TIER_RANGES`, `TIER_TYPICAL_ACCURACY` |
| Change move-grading thresholds or accuracy curve | `src/engine/metrics.ts` → `CLASS_THRESHOLDS`, `WIN_K`, `accuracyFromLoss` |
| Change analysis speed levels | `src/context/SettingsContext.tsx` → `DEPTH_PRESETS` |
| Change bot thinking depth / candidate count | `src/engine/bot.ts` → `BOT_DEPTH`, `BOT_MULTIPV` |
| Colors / fonts / radii | `src/index.css` `@theme` |
| Logo | `public/logo.svg` + `src/components/Logo.tsx`, then `npm run icons` |
| Sounds | `scripts/make-sounds.mjs`, then `npm run sounds` |
| Auth / trusted origins / secret | `server/auth.ts`, `data/.auth-secret`, env `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `TRUSTED_ORIGINS` |
| Server port | env `PORT` (default 8787); Vite proxy target in `vite.config.ts` |
| DB schema | `server/db.ts` |

### Key constants & limits
- Engine: Stockfish 19, hash 128 MB, threads `min(12, cores−1)` (=7 here), MultiPV 1/3/6 by use, preview depth `min(18, depth+1)`, hint depth `min(18, depth+2)`, bot depth 14.
- Limits: PGN ≤ 400 KB, summary ≤ 900 KB (dropped beyond), title ≤ 140 chars, 200 games listed per request, band id ≤ 32 chars, band label ≤ 64 chars.
- Cache key: `sf19-v1|<FEN>|mpv<1|3|6>|d<depth>` in IndexedDB `livechess-engine-cache` → `evals`.

---

## 12. Appendices

### 12.1 Files at a glance (line counts, generated assets excluded)
```
server/index.ts 202 · server/auth.ts 67 · server/db.ts 31
src/pages/Train.tsx 995 · Analyze.tsx 882 · Setup.tsx 377 · Settings.tsx 354 · Home.tsx 345 · History.tsx 212
src/components/Board.tsx 312 · Shell.tsx 294 · common.tsx 178 · ReportView.tsx 145 · MoveList.tsx 75 · Logo.tsx 43 · EvalBar.tsx 33
src/engine/engine.ts 301 · analysis.ts 261 · bot.ts 234 · chess-utils.ts 147 · metrics.ts 97 · cache.ts 75 · types.ts 27
src/context/EngineContext.tsx 72 · SettingsContext.tsx 75 · AuthContext.tsx 84 · GamesContext.tsx 86 · ToastContext.tsx 50
src/lib/sounds.ts 83 · api.ts 78 · utils.ts 64 · auth-client.ts 7
src/index.css 282 · src/main.tsx 35 · src/App.tsx 24
```
Assets: `public/engine` 191 MB (3 engine builds + licence), `public/pieces` 48 KB, `public/sounds` 328 KB, `public/icons` 152 KB, `src/data/openings.json` ≈366 KB, `dist/` ≈196 MB.

### 12.2 Environment used for development & testing
macOS (Apple Silicon, 8 logical cores), Node v24.22.3, npm 11.19.1, pnpm 11.21.0 (not used), Python 3.9.6 (helper scripts only), Google Chrome (Playwright `playwright-core` installed temporarily for QA and removed afterwards).

### 12.3 Glossary
- **FEN / EPD** — text encodings of a chess position / test-suite position record.
- **PGN** — standard game notation file.
- **MultiPV** — Stockfish option to report the top N moves instead of only the best.
- **Win% / win%-loss** — probability of winning from a position; a move's loss is how much of it the mover gives up.
- **NNUE** — Stockfish's neural network evaluation.
- **COOP/COEP** — HTTP headers that enable cross-origin isolation and therefore `SharedArrayBuffer`/WASM threads.
- **WASM** — WebAssembly; Stockfish compiled to run inside the browser.
- **Service worker / PWA** — browser tech that caches the app shell and allows "Install app".
