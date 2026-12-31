import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "../dist");
const seoSource = path.resolve(__dirname, "../../../packages/shared/src/seo.ts");

// Read base dist/index.html template (kept intact for Worker dynamic Edge SSR).
const templatePath = path.join(distDir, "index.html");
if (!fs.existsSync(templatePath)) {
  console.error("[prerender] dist/index.html missing — run vite build first.");
  process.exit(1);
}
const template = fs.readFileSync(templatePath, "utf8");
const origin = (
  process.env.PUBLIC_SITE_URL || "https://live-chess.hun-wrk0966.workers.dev"
).replace(/\/+$/, "");

// Dynamically evaluate compiled TS or extract via Node's native strip-types if available.
const seoMod = await import(seoSource);
const { ALL_INDEXABLE_ROUTES, CORE_SEO_ROUTES, TOP_OPENING_GUIDES } = seoMod;

function esc(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replaceAll("<", "\\u003c");
}

function renderBody(meta) {
  const nav = Object.values(CORE_SEO_ROUTES)
    .filter((r) => r.indexable)
    .map(
      (r) =>
        `<a href="${esc(r.path)}" style="color:inherit;text-decoration:none;font-size:13px;opacity:0.85;margin-right:16px">${esc(
          r.path === "/" ? "Overview" : r.path.slice(1).replace(/^\w/, (c) => c.toUpperCase()),
        )}</a>`,
    )
    .join("");
  const features = meta.features.length
    ? `<ul style="margin:16px 0 0;padding-left:18px;font-size:14px;line-height:1.7;opacity:0.82">${meta.features
        .map((f) => `<li>${esc(f)}</li>`)
        .join("")}</ul>`
    : "";
  const openings =
    meta.path === "/openings"
      ? `<section aria-label="Popular openings" style="margin-top:28px"><h2 style="font-size:18px;margin:0 0 10px">Popular Chess Openings</h2><p style="font-size:13.5px;line-height:1.8;opacity:0.85">${TOP_OPENING_GUIDES.map(
          (g) =>
            `<a href="/openings/${esc(g.slug)}" style="color:inherit;margin-right:14px;text-decoration:underline">${esc(g.name)} (${esc(g.eco)})</a>`,
        ).join(" ")}</p></section>`
      : "";
  return `<main data-prerender="true" style="max-width:960px;margin:0 auto;padding:32px 20px;font-family:Inter,system-ui,-apple-system,sans-serif">
<nav aria-label="Primary navigation" style="margin-bottom:28px">${nav}</nav>
<h1 style="font-size:32px;line-height:1.15;letter-spacing:-0.03em;margin:0 0 12px">${esc(meta.h1)}</h1>
<p style="font-size:15px;line-height:1.6;max-width:680px;margin:0;opacity:0.82">${esc(meta.summary)}</p>
${features}
${openings}
</main>`;
}

function renderPage(meta) {
  const canonical = `${origin}${meta.path === "/" ? "/" : meta.path}`;
  const ogImage = `${origin}/og-image.png`;
  const isOpeningGuide = meta.path.startsWith("/openings/");
  const crumbs = [
    { "@type": "ListItem", position: 1, name: "Live Chess", item: `${origin}/` },
    ...(isOpeningGuide
      ? [
          { "@type": "ListItem", position: 2, name: "Openings", item: `${origin}/openings` },
          { "@type": "ListItem", position: 3, name: meta.h1, item: canonical },
        ]
      : [{ "@type": "ListItem", position: 2, name: meta.h1, item: canonical }]),
  ];
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: meta.title,
      url: canonical,
      description: meta.description,
      isPartOf: { "@type": "WebSite", name: "Live Chess", url: `${origin}/` },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: crumbs,
    },
  ];
  const inject = [
    `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />`,
    `<meta name="author" content="Live Chess" />`,
    `<meta name="application-name" content="Live Chess" />`,
    `<link rel="canonical" href="${esc(canonical)}" />`,
    `<link rel="alternate" hreflang="en" href="${esc(canonical)}" />`,
    `<link rel="alternate" hreflang="x-default" href="${esc(canonical)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:site_name" content="Live Chess" />`,
    `<meta property="og:title" content="${esc(meta.title)}" />`,
    `<meta property="og:description" content="${esc(meta.description)}" />`,
    `<meta property="og:url" content="${esc(canonical)}" />`,
    `<meta property="og:image" content="${esc(ogImage)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(meta.title)}" />`,
    `<meta name="twitter:description" content="${esc(meta.description)}" />`,
    `<meta name="twitter:image" content="${esc(ogImage)}" />`,
    ...ld.map((obj) => `<script type="application/ld+json">${safeJsonLd(obj)}</script>`),
  ].join("\n    ");

  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(meta.title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${esc(meta.description)}" />`,
  );
  html = html.replace("</head>", `    ${inject}\n  </head>`);
  html = html.replace('<div id="root"></div>', `<div id="root">${renderBody(meta)}</div>`);
  return html;
}

let written = 0;
for (const meta of ALL_INDEXABLE_ROUTES) {
  if (meta.path === "/") continue; // Keep dist/index.html clean as the dynamic Worker SSR template
  const outDir = path.join(distDir, meta.path.replace(/^\/+/, ""));
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), renderPage(meta), "utf8");
  written += 1;
}
console.log(`[prerender] Wrote ${written} static prerendered route HTML files.`);
