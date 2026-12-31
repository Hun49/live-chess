import {
  ALL_INDEXABLE_ROUTES,
  CORE_SEO_ROUTES,
  TOP_OPENING_GUIDES,
  buildLlmsTxt,
  resolveRouteSeo,
  type RouteSeoMeta,
} from "@repo/shared/seo";
import type { Context } from "hono";
import type { AppEnv } from "../types.js";

export { CORE_SEO_ROUTES as SEO_ROUTES };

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
  return JSON.stringify(obj).replaceAll("<", "\\u003c");
}

function weakEtag(body: string): string {
  // Fast FNV-1a 32-bit hash for stable content ETags without async SubtleCrypto overhead
  let h = 2166136261;
  for (let i = 0; i < body.length; i++) {
    h ^= body.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `W/"${(h >>> 0).toString(36)}-${body.length.toString(36)}"`;
}

function resolveOrigin(reqUrl: string): string {
  try {
    return new URL(reqUrl).origin;
  } catch {
    return "https://live-chess.hun-wrk0966.workers.dev";
  }
}

function getEdgeCache(): Cache | null {
  return typeof caches !== "undefined" && "default" in caches
    ? (caches as unknown as { default: Cache }).default
    : null;
}

function cachePutSafe(c: Context<AppEnv>, key: Request, res: Response) {
  const edgeCache = getEdgeCache();
  if (!edgeCache) return;
  const p = edgeCache.put(key, res.clone()).catch(() => undefined);
  try {
    c.executionCtx.waitUntil(p);
  } catch {
    /* no ExecutionContext in unit test runtime */
  }
}

function buildStructuredData(meta: RouteSeoMeta, origin: string): unknown[] {
  const canonicalUrl = `${origin}${meta.path === "/" ? "/" : meta.path}`;
  if (meta.path === "/") {
    const blocks: unknown[] = [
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
    if (meta.faqs?.length) {
      blocks.push({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: meta.faqs.map((f) => ({
          "@type": "Question",
          name: f.question,
          acceptedAnswer: { "@type": "Answer", text: f.answer },
        })),
      });
    }
    return blocks;
  }

  const isOpeningGuide = meta.path.startsWith("/openings/");
  const crumbs = [
    { "@type": "ListItem", position: 1, name: "Live Chess", item: `${origin}/` },
    ...(isOpeningGuide
      ? [
          {
            "@type": "ListItem",
            position: 2,
            name: "Openings",
            item: `${origin}/openings`,
          },
          { "@type": "ListItem", position: 3, name: meta.h1, item: canonicalUrl },
        ]
      : [{ "@type": "ListItem", position: 2, name: meta.h1, item: canonicalUrl }]),
  ];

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
      itemListElement: crumbs,
    },
  ];
}

function buildSsrBodyFallback(meta: RouteSeoMeta): string {
  const navRoutes = Object.values(CORE_SEO_ROUTES).filter((r) => r.indexable);
  const navLinks = navRoutes
    .map(
      (r) =>
        `<a href="${escapeHtml(r.path)}" style="color:inherit;text-decoration:none;font-size:13px;opacity:0.85;margin-right:16px">${escapeHtml(
          r.path === "/" ? "Overview" : r.path.slice(1).replace(/^\w/, (ch) => ch.toUpperCase()),
        )}</a>`,
    )
    .join("");

  const items = meta.features.length
    ? `<ul style="margin:16px 0 0;padding-left:18px;font-size:14px;line-height:1.7;opacity:0.82">${meta.features
        .map((f) => `<li>${escapeHtml(f)}</li>`)
        .join("")}</ul>`
    : "";

  const openingLinks =
    meta.path === "/openings" || meta.path === "/"
      ? `<section aria-label="Popular openings" style="margin-top:28px"><h2 style="font-size:18px;margin:0 0 10px">Popular Chess Openings</h2><p style="font-size:13.5px;line-height:1.8;opacity:0.85">${TOP_OPENING_GUIDES.map(
          (g) =>
            `<a href="/openings/${escapeHtml(g.slug)}" style="color:inherit;margin-right:14px;text-decoration:underline">${escapeHtml(g.name)} (${escapeHtml(g.eco)})</a>`,
        ).join(" ")}</p></section>`
      : "";

  const faqSection = meta.faqs?.length
    ? `<section aria-label="Frequently asked questions" style="margin-top:28px"><h2 style="font-size:18px;margin:0 0 12px">FAQ</h2>${meta.faqs
        .map(
          (f) =>
            `<article style="margin-bottom:14px"><h3 style="font-size:14.5px;margin:0 0 4px">${escapeHtml(f.question)}</h3><p style="font-size:13.5px;line-height:1.55;margin:0;opacity:0.8">${escapeHtml(f.answer)}</p></article>`,
        )
        .join("")}</section>`
    : "";

  return `<main data-edge-ssr="true" style="max-width:960px;margin:0 auto;padding:32px 20px;font-family:Inter,system-ui,-apple-system,sans-serif">
<nav aria-label="Primary navigation" style="margin-bottom:28px">${navLinks}</nav>
<h1 style="font-size:32px;line-height:1.15;letter-spacing:-0.03em;margin:0 0 12px">${escapeHtml(meta.h1)}</h1>
<p style="font-size:15px;line-height:1.6;max-width:680px;margin:0;opacity:0.82">${escapeHtml(meta.summary)}</p>
${items}
${openingLinks}
${faqSection}
</main>`;
}

export function injectRouteSeo(
  templateHtml: string,
  meta: RouteSeoMeta,
  origin: string,
  options?: { forceNoIndex?: boolean | undefined; googleSiteVerification?: string | undefined },
): string {
  const canonicalUrl = `${origin}${meta.path === "/" ? "/" : meta.path}`;
  const ogImage = `${origin}/og-image.png`;
  const robots =
    meta.indexable && !options?.forceNoIndex
      ? "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"
      : "noindex, follow";
  const ldBlocks =
    meta.indexable && !options?.forceNoIndex
      ? buildStructuredData(meta, origin)
          .map((obj) => `<script type="application/ld+json">${safeJsonLd(obj)}</script>`)
          .join("\n    ")
      : "";

  const headInject = [
    `<meta name="robots" content="${robots}" />`,
    `<meta name="author" content="Live Chess" />`,
    `<meta name="application-name" content="Live Chess" />`,
    options?.googleSiteVerification
      ? `<meta name="google-site-verification" content="${escapeHtml(options.googleSiteVerification)}" />`
      : "",
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    `<link rel="alternate" hreflang="en" href="${escapeHtml(canonicalUrl)}" />`,
    `<link rel="alternate" hreflang="x-default" href="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:site_name" content="Live Chess" />`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:image" content="${escapeHtml(ogImage)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="Live Chess — Free Stockfish 19 Game Analyzer, Insights & Opening Coach" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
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
  const urls = ALL_INDEXABLE_ROUTES.map((r) => {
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

async function serveCachedText(
  c: Context<AppEnv>,
  contentType: string,
  body: string,
  cacheControl = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
) {
  const etag = weakEtag(body);
  if (c.req.header("if-none-match") === etag) {
    return new Response(null, {
      status: 304,
      headers: { ETag: etag, "Cache-Control": cacheControl },
    });
  }
  const edgeCache = getEdgeCache();
  const cacheKey = new Request(c.req.url, { method: "GET" });
  if (edgeCache && c.req.method === "GET") {
    const hit = await edgeCache.match(cacheKey).catch(() => undefined);
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.set("X-Edge-Cache", "HIT");
      return new Response(hit.body, { status: 200, headers });
    }
  }
  const res = new Response(c.req.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      ETag: etag,
      Vary: "Accept-Encoding",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
      "X-Edge-Cache": "MISS",
    },
  });
  if (c.req.method === "GET") cachePutSafe(c, cacheKey, res);
  return res;
}

export function handleRobotsTxt(c: Context<AppEnv>) {
  return serveCachedText(c, "text/plain; charset=utf-8", buildRobotsTxt(resolveOrigin(c.req.url)));
}

export function handleSitemapXml(c: Context<AppEnv>) {
  return serveCachedText(
    c,
    "application/xml; charset=utf-8",
    buildSitemapXml(resolveOrigin(c.req.url)),
  );
}

export function handleLlmsTxt(c: Context<AppEnv>) {
  return serveCachedText(c, "text/plain; charset=utf-8", buildLlmsTxt(resolveOrigin(c.req.url)));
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

async function getBaseTemplate(c: Context<AppEnv>, origin: string): Promise<string> {
  if (cachedIndexHtml) return cachedIndexHtml;
  const assetRes = await c.env.ASSETS.fetch(new Request(`${origin}/index.html`));
  if (assetRes.ok) {
    const text = await assetRes.text();
    if (text.includes('<div id="root"></div>')) {
      cachedIndexHtml = text;
      cachedBuildDate = new Date().toISOString().slice(0, 10);
    }
    return text;
  }
  return FALLBACK_TEMPLATE;
}

export async function handleEdgeSsr(c: Context<AppEnv>) {
  const url = new URL(c.req.url);

  // Canonical 301 redirect for non-root trailing slashes (/drills/ -> /drills)
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    const target = `${url.origin}${url.pathname.slice(0, -1)}${url.search}`;
    return new Response(null, {
      status: 301,
      headers: {
        Location: target,
        "Cache-Control": "public, max-age=86400, s-maxage=604800",
      },
    });
  }

  const meta = resolveRouteSeo(url.pathname);
  if (!meta) {
    // Unknown opening slug returns a real 404 (no soft-404 index bloat in Google Search Console)
    if (url.pathname.startsWith("/openings/")) {
      const template = await getBaseTemplate(c, url.origin);
      const notFoundMeta: RouteSeoMeta = {
        path: url.pathname,
        title: "Opening Guide Not Found | Live Chess",
        description: "Browse 3,865 ECO opening lines in the Live Chess Opening Trainer.",
        h1: "Opening guide not found",
        summary: "That opening URL does not exist. Explore all 3,865 ECO lines in the trainer.",
        features: [],
        indexable: false,
        priority: "0.0",
        changefreq: "monthly",
      };
      const html = injectRouteSeo(template, notFoundMeta, url.origin, { forceNoIndex: true });
      return new Response(c.req.method === "HEAD" ? null : html, {
        status: 404,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "X-Robots-Tag": "noindex, nofollow",
          "Cache-Control": "public, max-age=300",
        },
      });
    }
    return c.env.ASSETS.fetch(c.req.raw);
  }

  const hasDynamicParams =
    meta.path === "/analyze" && (url.searchParams.has("fen") || url.searchParams.has("game"));
  const forceNoIndex = !meta.indexable || hasDynamicParams;

  const cacheControl = forceNoIndex
    ? "private, no-cache"
    : "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400";
  const edgeCache = !forceNoIndex ? getEdgeCache() : null;
  const cacheKey = new Request(`${url.origin}${meta.path}`, { method: "GET" });

  if (edgeCache && c.req.method === "GET") {
    const hit = await edgeCache.match(cacheKey).catch(() => undefined);
    if (hit) {
      const hitEtag = hit.headers.get("etag");
      if (hitEtag && c.req.header("if-none-match") === hitEtag) {
        return new Response(null, {
          status: 304,
          headers: {
            ETag: hitEtag,
            Vary: "Accept-Encoding",
            "Cache-Control": cacheControl,
            "X-Robots-Tag":
              "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
          },
        });
      }
      const headers = new Headers(hit.headers);
      headers.set("X-Edge-Cache", "HIT");
      return new Response(hit.body, { status: 200, headers });
    }
  }

  const template = await getBaseTemplate(c, url.origin);
  const html = injectRouteSeo(template, meta, url.origin, {
    forceNoIndex,
    googleSiteVerification: c.env.GOOGLE_SITE_VERIFICATION,
  });
  const etag = weakEtag(html);

  if (c.req.header("if-none-match") === etag) {
    return new Response(null, {
      status: 304,
      headers: { ETag: etag, Vary: "Accept-Encoding", "Cache-Control": cacheControl },
    });
  }

  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    ETag: etag,
    Vary: "Accept-Encoding",
    "Cache-Control": cacheControl,
    "X-Edge-Cache": forceNoIndex ? "BYPASS" : "MISS",
    "X-Robots-Tag": forceNoIndex
      ? "noindex, follow"
      : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
  });

  const res = new Response(c.req.method === "HEAD" ? null : html, { status: 200, headers });
  if (edgeCache && c.req.method === "GET") {
    cachePutSafe(c, cacheKey, res);
  }
  return res;
}
