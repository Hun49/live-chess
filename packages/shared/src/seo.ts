export interface SeoFaqItem {
  question: string;
  answer: string;
}

export interface RouteSeoMeta {
  path: string;
  title: string;
  description: string;
  h1: string;
  summary: string;
  features: string[];
  faqs?: SeoFaqItem[];
  indexable: boolean;
  priority: string;
  changefreq: "daily" | "weekly" | "monthly";
}

export interface OpeningGuideMeta {
  slug: string;
  eco: string;
  name: string;
  moves: string;
  side: "w" | "b";
  tagline: string;
  plan: string;
}

export const HOME_FAQS: SeoFaqItem[] = [
  {
    question: "Is Live Chess free to use with Stockfish 19?",
    answer:
      "Yes. Stockfish 19 runs directly in your browser via WebAssembly with no per-game paywall for game reviews, Elo bot training, opening drills, or custom position setups.",
  },
  {
    question: "Can Live Chess analyze my Chess.com games automatically?",
    answer:
      "Yes. Connect your public Chess.com username to sync your games, run a resumable 0–100 game weakness scan, and turn your real mistakes into spaced-repetition drills.",
  },
  {
    question: "What does the 0–100 game Player Insights scanner measure?",
    answer:
      "It tracks Opening, Middlegame, and Endgame accuracy, White vs Black win rates, hanging pieces, missed tactics, opening leaks, time trouble, and blown winning positions (+3 / 80%+).",
  },
  {
    question: "How many chess openings can I practice on Live Chess?",
    answer:
      "Live Chess includes 3,865 ECO opening lines grouped by family and branch with guided learning, move-by-move quiz mode, progress tracking, and a personal opening explorer.",
  },
];

export const TOP_OPENING_GUIDES: OpeningGuideMeta[] = [
  {
    slug: "sicilian-defense",
    eco: "B20",
    name: "Sicilian Defense",
    moves: "1. e4 c5",
    side: "b",
    tagline: "Black's most ambitious, fighting reply to 1. e4.",
    plan: "Fight for the d4 square asymmetrically, avoid symmetrical play, and create counterplay along the half-open c-file.",
  },
  {
    slug: "italian-game",
    eco: "C50",
    name: "Italian Game",
    moves: "1. e4 e5 2. Nf3 Nc6 3. Bc4",
    side: "w",
    tagline: "Classical development aimed squarely at the f7 square.",
    plan: "Develop smoothly, castle kingside, contest the center with c3 and d4, and keep tactical pressure on f7.",
  },
  {
    slug: "london-system",
    eco: "A48",
    name: "London System",
    moves: "1. d4 Nf6 2. Nf3 g6 3. Bf4",
    side: "w",
    tagline: "A rock-solid d4 setup with consistent piece harmony.",
    plan: "Build the d4-e3-c3 pyramid, develop the dark-squared bishop outside the pawn chain, and clamp down on e5.",
  },
  {
    slug: "queens-gambit",
    eco: "D06",
    name: "Queen's Gambit",
    moves: "1. d4 d5 2. c4",
    side: "w",
    tagline: "The cornerstone classical opening for White.",
    plan: "Deflect Black's d5 pawn to claim a broad central majority and develop active pieces down the c-file.",
  },
  {
    slug: "caro-kann-defense",
    eco: "B10",
    name: "Caro-Kann Defense",
    moves: "1. e4 c6",
    side: "b",
    tagline: "A resilient, low-blunder reply to 1. e4.",
    plan: "Prepare 2...d5 with solid pawn support while keeping the light-squared bishop free to develop outside the chain.",
  },
  {
    slug: "ruy-lopez",
    eco: "C60",
    name: "Ruy Lopez",
    moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5",
    side: "w",
    tagline: "The Spanish Game — centuries of positional mastery.",
    plan: "Pressure the knight defending e5, castle early, and fight for lasting central space and piece coordination.",
  },
  {
    slug: "french-defense",
    eco: "C00",
    name: "French Defense",
    moves: "1. e4 e6",
    side: "b",
    tagline: "Counterattacking structure built around a rock-hard d5 chain.",
    plan: "Strike back against White's pawn center with ...c5 and ...Qb6 while activating the dark squares.",
  },
  {
    slug: "kings-indian-defense",
    eco: "E61",
    name: "King's Indian Defense",
    moves: "1. d4 Nf6 2. c4 g6 3. Nc3",
    side: "b",
    tagline: "Hypermodern counterattack leading to dramatic kingside storms.",
    plan: "Fianchetto the dark-squared bishop, castle safely, then challenge White's center with ...e5 or ...c5.",
  },
  {
    slug: "vienna-game",
    eco: "C25",
    name: "Vienna Game",
    moves: "1. e4 e5 2. Nc3",
    side: "w",
    tagline: "A sharp club favorite preparing f4 with strong kingside attacks.",
    plan: "Control d5 flexibly with Nc3, develop Bc4, and launch an early f4 pawn break when Black plays passively.",
  },
  {
    slug: "scandinavian-defense",
    eco: "B01",
    name: "Scandinavian Defense",
    moves: "1. e4 d5",
    side: "b",
    tagline: "Immediate central challenge right on move one.",
    plan: "Eliminate White's e4 pawn early, keep the pawn structure clean, and develop smoothly without hanging pieces.",
  },
  {
    slug: "scotch-game",
    eco: "C44",
    name: "Scotch Game",
    moves: "1. e4 e5 2. Nf3 Nc6 3. d4",
    side: "w",
    tagline: "Open the center early to seize initiative and active pieces.",
    plan: "Trade central pawns on move 3 to gain open lines, fast piece development, and direct tactical chances.",
  },
  {
    slug: "slav-defense",
    eco: "D10",
    name: "Slav Defense",
    moves: "1. d4 d5 2. c4 c6",
    side: "b",
    tagline: "Classical solidity against the Queen's Gambit.",
    plan: "Support d5 with a pawn so the light-squared bishop can develop to f5 or g4 instead of getting trapped.",
  },
  {
    slug: "petrov-defense",
    eco: "C42",
    name: "Petrov's Defense",
    moves: "1. e4 e5 2. Nf3 Nf6",
    side: "b",
    tagline: "Principled symmetry that neutralizes early White attacks.",
    plan: "Counterattack e4 immediately, simplify cleanly when pressed, and reach balanced middlegames.",
  },
  {
    slug: "english-opening",
    eco: "A10",
    name: "English Opening",
    moves: "1. c4",
    side: "w",
    tagline: "A flexible flank opening controlling the d5 square.",
    plan: "Build a harmonious queenside fianchetto structure and transpose into favorable Sicilian or d4 setups.",
  },
  {
    slug: "pirc-defense",
    eco: "B00",
    name: "Pirc Defense",
    moves: "1. e4 d6",
    side: "b",
    tagline: "Invite White forward, then strike the center dynamically.",
    plan: "Develop Nf6, g6, and Bg7 rapidly, castle early, and undermine White's extended pawns with ...e5 or ...c5.",
  },
  {
    slug: "nimzo-indian-defense",
    eco: "E20",
    name: "Nimzo-Indian Defense",
    moves: "1. d4 Nf6 2. c4 e6 3. Nc3 Bb4",
    side: "b",
    tagline: "Elite positional defense pinning White's knight and contesting e4.",
    plan: "Control e4 indirectly by pinning c3, stay flexible with pawn structure, and exploit doubled pawns if White allows them.",
  },
];

export const CORE_SEO_ROUTES: Record<string, RouteSeoMeta> = {
  "/": {
    path: "/",
    title: "Live Chess — Free Stockfish 19 Game Analyzer, Trainer & Opening Coach",
    description:
      "Analyze Chess.com games with Stockfish 19, train against realistic Elo bots, scan 0–100 games for weaknesses, drill blunders, and master openings.",
    h1: "Live Chess — Analyze. Train. Climb.",
    summary:
      "A fast, privacy-first chess training workstation powered by in-browser Stockfish 19 NNUE, personal Chess.com game insights, and targeted blunder drills.",
    features: [
      "Stockfish 19 game analyzer with accuracy reports, eval graph, and brilliant moves",
      "Train against realistic Elo-calibrated bots from beginner to full Stockfish strength",
      "0–100 game player insights covering openings, middlegame tactics, endgames, and blown wins",
      "Interactive opening trainer with 3,865 ECO lines and custom FEN board editor",
    ],
    faqs: HOME_FAQS,
    indexable: true,
    priority: "1.0",
    changefreq: "weekly",
  },
  "/analyze": {
    path: "/analyze",
    title: "Game Analyzer — Stockfish 19 Deep Review | Live Chess",
    description:
      "Paste any PGN, load a FEN, or sync Chess.com games for fast Stockfish 19 review with accuracy scores, eval bars, threat radar, and move explanations.",
    h1: "Stockfish 19 Game Analyzer",
    summary:
      "Inspect every move with multi-PV engine lines, win-probability graphs, hanging-piece threat radar, and Chess.com archive syncing.",
    features: [
      "Fast multi-threaded Stockfish 19 analysis directly in your browser",
      "Move classification from Brilliant and Best to Mistake, Miss, and Blunder",
      "Automatic Chess.com sync with side-aware mistake harvesting into drills",
    ],
    indexable: true,
    priority: "0.9",
    changefreq: "weekly",
  },
  "/train": {
    path: "/train",
    title: "Train vs Bots — Realistic Elo Sparring | Live Chess",
    description:
      "Play chess against Elo-calibrated Stockfish 19 bots from beginner to master strength, practice custom positions, and review every game after checkmate.",
    h1: "Train Against Elo-Calibrated Bots",
    summary:
      "Spar against realistic opponents across skill bands or play full-strength Stockfish 19 from the starting position or any custom setup.",
    features: [
      "Elo bands calibrated for realistic club and beginner play",
      "Full-strength Stockfish 19 mode with brilliant move highlights",
      "One-click post-game review and blunder drill creation",
    ],
    indexable: true,
    priority: "0.9",
    changefreq: "weekly",
  },
  "/drills": {
    path: "/drills",
    title: "Player Insights & Blunder Drills — Fix Your Weaknesses | Live Chess",
    description:
      "Scan 0–100 games to reveal strengths, leaks, phase accuracy, and blown wins, then drill your own past mistakes or 32 starter tactical patterns.",
    h1: "Player Insights & Targeted Drills",
    summary:
      "Discover where you lose rating points across openings, middlegame tactics, endgames, hanging pieces, and blown winning positions.",
    features: [
      "Resumable 0–100 game Stockfish scan with Opening, Middlegame, and Endgame accuracy",
      "Blown-win conversion tracking and White vs Black splits",
      "Spaced-repetition blunder drills, Woodpecker sprints, and 32 starter patterns",
    ],
    indexable: true,
    priority: "0.9",
    changefreq: "weekly",
  },
  "/openings": {
    path: "/openings",
    title: "Opening Trainer & Personal Explorer — 3,865 ECO Lines | Live Chess",
    description:
      "Learn and drill 3,865 chess openings interactively with progress tracking, personal game explorer leak detection, and coach-guided move testing.",
    h1: "Opening Trainer & Explorer",
    summary:
      "Master main lines interactively, track streaks across ECO families, and spot your weakest openings from synced Chess.com games.",
    features: [
      "3,865 searchable ECO opening lines with family grouping",
      "Interactive move-by-move testing with voice-ready coach feedback",
      "Personal opening explorer highlighting high-loss lines",
    ],
    indexable: true,
    priority: "0.8",
    changefreq: "weekly",
  },
  "/setup": {
    path: "/setup",
    title: "Board Editor & Custom FEN Setup | Live Chess",
    description:
      "Build any chess position with click-to-place and legal drag-to-move editing, copy or load FEN strings, then analyze or play it against Stockfish 19.",
    h1: "Interactive Board Editor",
    summary:
      "Set up endgames, tactics, or training positions quickly using click-to-spawn palettes and drag-to-move validation.",
    features: [
      "Fast piece placement popover with color toggle and legal drag moves",
      "Import/export FEN strings with instant legality checks",
      "Send positions directly to Analyze or Train vs Stockfish 19",
    ],
    indexable: true,
    priority: "0.7",
    changefreq: "monthly",
  },
  "/history": {
    path: "/history",
    title: "Game History | Live Chess",
    description:
      "Review, search, rename, and reopen your saved Live Chess training and analysis sessions.",
    h1: "Game History",
    summary: "Your private ledger of saved training games and analyzed PGNs.",
    features: [],
    indexable: false,
    priority: "0.1",
    changefreq: "monthly",
  },
  "/settings": {
    path: "/settings",
    title: "Settings & Chess.com Sync | Live Chess",
    description:
      "Configure Live Chess theme, Stockfish engine mode, coach voice, and Chess.com account sync.",
    h1: "Settings",
    summary: "Customize appearance, engine strength, audio, coach voice, and account settings.",
    features: [],
    indexable: false,
    priority: "0.1",
    changefreq: "monthly",
  },
};

export function openingGuideToSeo(guide: OpeningGuideMeta): RouteSeoMeta {
  const path = `/openings/${guide.slug}`;
  const sideLabel = guide.side === "w" ? "White" : "Black";
  return {
    path,
    title: `${guide.name} (${guide.eco}) — Lines, Plan & Interactive Trainer | Live Chess`,
    description: `Learn the ${guide.name} (${guide.moves}, ECO ${guide.eco}) for ${sideLabel}. ${guide.tagline} Practice branches interactively and test moves against Stockfish 19.`,
    h1: `${guide.name} (${guide.eco})`,
    summary: `${guide.moves} — ${guide.tagline} ${guide.plan}`,
    features: [
      `Recommended side: ${sideLabel} · ECO ${guide.eco} · Key line: ${guide.moves}`,
      `Strategic goal: ${guide.plan}`,
      "Interactive move-by-move quiz mode with instant coach feedback",
      "Spar directly from this opening against Elo-calibrated Stockfish 19 bots",
    ],
    indexable: true,
    priority: "0.8",
    changefreq: "monthly",
  };
}

export const OPENING_GUIDE_MAP: Record<string, OpeningGuideMeta> = Object.fromEntries(
  TOP_OPENING_GUIDES.map((g) => [g.slug, g]),
);

export const ALL_INDEXABLE_ROUTES: RouteSeoMeta[] = [
  ...Object.values(CORE_SEO_ROUTES).filter((r) => r.indexable),
  ...TOP_OPENING_GUIDES.map(openingGuideToSeo),
];

export function resolveRouteSeo(pathname: string): RouteSeoMeta | null {
  const normalized =
    pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname || "/";
  if (normalized in CORE_SEO_ROUTES) {
    return CORE_SEO_ROUTES[normalized] ?? null;
  }
  if (normalized.startsWith("/openings/")) {
    const slug = normalized.slice("/openings/".length);
    const guide = OPENING_GUIDE_MAP[slug];
    return guide ? openingGuideToSeo(guide) : null;
  }
  return null;
}

export function buildLlmsTxt(origin: string): string {
  const openingLines = TOP_OPENING_GUIDES.map(
    (g) => `- [${g.name} (${g.eco})](${origin}/openings/${g.slug}): ${g.moves} — ${g.tagline}`,
  ).join("\n");
  return [
    "# Live Chess",
    "",
    "> Free browser-based chess analyzer, Elo-calibrated bot trainer, 0–100 game player insights dashboard, blunder drill gym, and 3,865-line ECO opening coach powered by Stockfish 19 NNUE.",
    "",
    "## Core Tools",
    `- [Overview](${origin}/): Main workstation dashboard`,
    `- [Stockfish 19 Game Analyzer](${origin}/analyze): PGN/FEN deep review, accuracy reports, eval graph, brilliant moves, Chess.com sync`,
    `- [Train vs Bots](${origin}/train): Realistic Elo bands and full-strength Stockfish 19 sparring`,
    `- [Player Insights & Blunder Drills](${origin}/drills): 0–100 game weakness scan (opening/middlegame/endgame accuracy, blown-win conversion, hanging pieces, tactics, time trouble) and Woodpecker drills`,
    `- [Opening Trainer & Explorer](${origin}/openings): 3,865 ECO lines with interactive quiz mode and personal game explorer`,
    `- [Board Editor](${origin}/setup): Click-to-spawn and legal drag-to-move FEN setup`,
    "",
    "## Popular Chess Opening Guides",
    openingLines,
    "",
    "## Indexing",
    `- Sitemap: ${origin}/sitemap.xml`,
    `- Robots: ${origin}/robots.txt`,
    "",
  ].join("\n");
}
