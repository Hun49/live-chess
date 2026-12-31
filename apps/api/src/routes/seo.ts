import type { Context } from "hono";
import type { AppEnv } from "../types.js";

export interface RouteSeoMeta {
  path: string;
  title: string;
  description: string;
  h1: string;
  summary: string;
  features: string[];
  indexable: boolean;
  priority: string;
  changefreq: "daily" | "weekly" | "monthly";
}

export const SEO_ROUTES: Record<string, RouteSeoMeta> = {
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

const INDEXABLE_LIST = Object.values(SEO_ROUTES).filter((r) => r.indexable);

// Cached in-isolate template string to avoid redundant ASSETS.fetch calls for SSR
let cachedIndexHtml: string | null = null;
let cachedBuildDate = new Date().toISOString().slice(0, 10);

export function resetSeoTemplateCache() {
  cachedIndexHtml = null;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function safeJsonLd(obj: unknown): string {
  // Prevent closing </script> injection inside JSON-LD blocks
  return JSON.stringify(obj).replaceAll("<", "\\u003c");
}

function resolveOrigin(reqUrl: string): string {
  try {
    const u = new URL(reqUrl);
    return u.origin;
  } catch {
    return "https://live-chess.hun-wrk0966.workers.dev";
  }
}

function normalizePath(pathname: string): string {
  if (!pathname || pathname === "/") return "/";
  return pathname.endsWith("/") && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
}

function buildStructuredData(meta: RouteSeoMeta, origin: string): unknown[] {
  const canonicalUrl = `${origin}${meta.path === "/" ? "/" : meta.path}`;
  if (meta.path === "/") {
    return [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "Live Chess",
        url: `${origin}/`,
        description: meta.description,
      },
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: "Live Chess",
        url: `${origin}/`,
        applicationCategory: "GameApplication",
        operatingSystem: "Any",
        browserRequirements: "Requires a modern browser with WebAssembly support.",
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        description: meta.description,
        featureList: meta.features,
      },
    ];
  }

  return [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: meta.title,
      url: canonicalUrl,
      description: meta.description,
      isPartOf: { "@type": "WebSite", name: "Live Chess", url: `${origin}/` },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Live Chess", item: `${origin}/` },
        { "@type": "ListItem", position: 2, name: meta.h1, item: canonicalUrl },
      ],
    },
  ];
}

function buildSsrBodyFallback(meta: RouteSeoMeta): string {
  const navLinks = INDEXABLE_LIST.map(
    (r) =>
      `<a href="${escapeHtml(r.path)}" style="color:inherit;text-decoration:none;font-size:13px;opacity:0.85;margin-right:16px">${escapeHtml(
        r.path === "/" ? "Overview" : r.path.slice(1).replace(/^\w/, (ch) => ch.toUpperCase()),
      )}</a>`,
  ).join("");

  const items = meta.features.length
    ? `<ul style="margin:16px 0 0;padding-left:18px;font-size:14px;line-height:1.7;opacity:0.8">${meta.features
        .map((f) => `<li>${escapeHtml(f)}</li>`)
        .join("")}</ul>`
    : "";

  return `<main data-edge-ssr="true" style="max-width:960px;margin:0 auto;padding:32px 20px;font-family:Inter,system-ui,-apple-system,sans-serif">
<nav aria-label="Primary navigation" style="margin-bottom:28px">${navLinks}</nav>
<h1 style="font-size:32px;line-height:1.15;letter-spacing:-0.03em;margin:0 0 12px">${escapeHtml(meta.h1)}</h1>
<p style="font-size:15px;line-height:1.6;max-width:680px;margin:0;opacity:0.82">${escapeHtml(meta.summary)}</p>
${items}
</main>`;
}

export function injectRouteSeo(
  templateHtml: string,
  meta: RouteSeoMeta,
  origin: string,
  options?: { forceNoIndex?: boolean },
): string {
  const canonicalUrl = `${origin}${meta.path === "/" ? "/" : meta.path}`;
  const ogImage = `${origin}/icons/icon-512.png`;
  const robots =
    meta.indexable && !options?.forceNoIndex
      ? "index, follow, max-image-preview:large"
      : "noindex, follow";
  const ldBlocks = meta.indexable
    ? buildStructuredData(meta, origin)
        .map((obj) => `<script type="application/ld+json">${safeJsonLd(obj)}</script>`)
        .join("\n    ")
    : "";

  const headInject = [
    `<meta name="robots" content="${robots}" />`,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Live Chess" />`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:image" content="${escapeHtml(ogImage)}" />`,
    `<meta property="og:image:width" content="512" />`,
    `<meta property="og:image:height" content="512" />`,
    `<meta property="og:image:alt" content="Live Chess app emblem" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(ogImage)}" />`,
    ldBlocks,
  ]
    .filter(Boolean)
    .join("\n    ");

  let html = templateHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(meta.title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
  );
  html = html.replace("</head>", `    ${headInject}\n  </head>`);
  html = html.replace(
    '<div id="root"></div>',
    `<div id="root">${buildSsrBodyFallback(meta)}</div>`,
  );
  return html;
}

export function buildRobotsTxt(origin: string): string {
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /engine/",
    "Disallow: /history",
    "Disallow: /settings",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");
}

export function buildSitemapXml(origin: string, lastmod = cachedBuildDate): string {
  const urls = INDEXABLE_LIST.map((r) => {
    const loc = `${origin}${r.path === "/" ? "/" : r.path}`;
    return [
      "  <url>",
      `    <loc>${escapeXml(loc)}</loc>`,
      `    <lastmod>${escapeXml(lastmod)}</lastmod>`,
      `    <changefreq>${r.changefreq}</changefreq>`,
      `    <priority>${r.priority}</priority>`,
      "  </url>",
    ].join("\n");
  }).join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urls,
    "</urlset>",
    "",
  ].join("\n");
}

export function handleRobotsTxt(c: Context<AppEnv>) {
  const origin = resolveOrigin(c.req.url);
  return new Response(buildRobotsTxt(origin), {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function handleSitemapXml(c: Context<AppEnv>) {
  const origin = resolveOrigin(c.req.url);
  return new Response(buildSitemapXml(origin), {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const FALLBACK_TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="description" content="Live Chess" />
    <title>Live Chess</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

export async function handleEdgeSsr(c: Context<AppEnv>) {
  const url = new URL(c.req.url);
  const path = normalizePath(url.pathname);
  const meta = SEO_ROUTES[path];
  if (!meta) {
    return c.env.ASSETS.fetch(c.req.raw);
  }

  let template = cachedIndexHtml;
  if (!template) {
    const assetRes = await c.env.ASSETS.fetch(new Request(`${url.origin}/index.html`));
    if (assetRes.ok) {
      const text = await assetRes.text();
      if (text.includes('<div id="root"></div>')) {
        template = text;
        cachedIndexHtml = text;
        cachedBuildDate = new Date().toISOString().slice(0, 10);
      } else {
        template = text;
      }
    } else {
      template = FALLBACK_TEMPLATE;
    }
  }

  // Prevent duplicate-content indexing for deep parameterized links (e.g. /analyze?fen=...)
  const hasDynamicParams =
    path === "/analyze" && (url.searchParams.has("fen") || url.searchParams.has("game"));
  const forceNoIndex = !meta.indexable || hasDynamicParams;

  const html = injectRouteSeo(template, meta, url.origin, { forceNoIndex });
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    Vary: "Accept-Encoding",
    "Cache-Control": forceNoIndex
      ? "private, no-cache"
      : "public, max-age=0, s-maxage=300, stale-while-revalidate=3600",
  });
  if (forceNoIndex) {
    headers.set("X-Robots-Tag", "noindex, follow");
  }
  return new Response(c.req.method === "HEAD" ? null : html, { status: 200, headers });
}
