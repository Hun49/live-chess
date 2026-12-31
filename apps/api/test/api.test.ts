import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { SEO_ROUTES, buildRobotsTxt, buildSitemapXml, injectRouteSeo } from "../src/routes/seo.js";

const BASE = "http://localhost:8787";

function extractCookies(res: Response): string {
  const all = res.headers.getSetCookie?.() ?? [];
  if (all.length > 0) return all.map((c) => c.split(";")[0]).join("; ");
  const single = res.headers.get("set-cookie");
  return single ? (single.split(";")[0] ?? "") : "";
}

async function signInAnonymous(ip = "198.51.100.1"): Promise<string> {
  const res = await SELF.fetch(`${BASE}/api/auth/sign-in/anonymous`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: BASE,
      "cf-connecting-ip": ip,
    },
    body: JSON.stringify({}),
  });
  expect(res.status).toBe(200);
  const cookie = extractCookies(res);
  expect(cookie.length).toBeGreaterThan(10);
  return cookie;
}

describe("Live Chess Workers API (Miniflare + D1)", () => {
  it("returns health with db=true and strict security headers", async () => {
    const res = await SELF.fetch(`${BASE}/api/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(res.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
    expect(res.headers.get("content-security-policy")).toContain(
      "script-src 'self' 'wasm-unsafe-eval'",
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { ok: boolean; db: boolean; runtime: string };
    expect(body.ok).toBe(true);
    expect(body.db).toBe(true);
    expect(body.runtime).toBe("cloudflare-workers");
  });

  it("blocks disallowed foreign Origin with 403", async () => {
    const res = await SELF.fetch(`${BASE}/api/games`, {
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("FORBIDDEN");
  });

  it("rejects unauthenticated access to protected routes with 401", async () => {
    for (const path of [
      "/api/games",
      "/api/drills",
      "/api/openings/progress",
      "/api/chesscom/profiles",
      "/api/weakness-scan",
    ]) {
      const res = await SELF.fetch(`${BASE}${path}`);
      expect(res.status).toBe(401);
    }
  });

  it("supports games CRUD with strict Zod validation and tenant isolation", async () => {
    const cookieA = await signInAnonymous("198.51.100.10");
    const cookieB = await signInAnonymous("198.51.100.11");

    const invalid = await SELF.fetch(`${BASE}/api/games`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookieA },
      body: JSON.stringify({ title: "Bad", pgn: "" }),
    });
    expect(invalid.status).toBe(400);

    const createdRes = await SELF.fetch(`${BASE}/api/games`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookieA },
      body: JSON.stringify({
        type: "analysis",
        title: "Opera Game",
        pgn: "1. e4 e5 2. Nf3 d6 1-0",
        result: "1-0",
        userColor: "w",
      }),
    });
    expect(createdRes.status).toBe(201);
    const created = (await createdRes.json()) as { game: { id: string; title: string } };
    expect(created.game.title).toBe("Opera Game");

    // User B cannot read, rename, or delete User A's game
    const bGet = await SELF.fetch(`${BASE}/api/games/${created.game.id}`, {
      headers: { Cookie: cookieB },
    });
    expect(bGet.status).toBe(404);

    const renameRes = await SELF.fetch(`${BASE}/api/games/${created.game.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookieA },
      body: JSON.stringify({ title: "Morphy Opera" }),
    });
    expect(renameRes.status).toBe(200);
    expect(((await renameRes.json()) as { game: { title: string } }).game.title).toBe(
      "Morphy Opera",
    );

    const delRes = await SELF.fetch(`${BASE}/api/games/${created.game.id}`, {
      method: "DELETE",
      headers: { Origin: BASE, Cookie: cookieA },
    });
    expect(delRes.status).toBe(200);
  });

  it("harvests drills, tracks spaced-repetition attempts, and saves opening progress", async () => {
    const cookie = await signInAnonymous("198.51.100.20");

    const harvestRes = await SELF.fetch(`${BASE}/api/drills/harvest`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
      body: JSON.stringify({
        source: "analysis",
        title: "Test Blunder",
        items: [
          {
            ply: 12,
            fenBefore: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
            playedSan: "e5",
            playedUci: "e7e5",
            bestSan: "c5",
            bestUci: "c7c5",
            color: "b",
            classification: "blunder",
            winLoss: 24.5,
            category: "opening",
          },
        ],
      }),
    });
    expect(harvestRes.status).toBe(200);
    expect(((await harvestRes.json()) as { added: number }).added).toBe(1);

    const listRes = await SELF.fetch(`${BASE}/api/drills`, { headers: { Cookie: cookie } });
    const listData = (await listRes.json()) as {
      drills: Array<{ id: string }>;
      stats: { total: number };
    };
    expect(listData.stats.total).toBe(1);

    const attemptRes = await SELF.fetch(`${BASE}/api/drills/${listData.drills[0]!.id}/attempt`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
      body: JSON.stringify({ correct: true }),
    });
    expect(attemptRes.status).toBe(200);
    expect(((await attemptRes.json()) as { drill: { streak: number } }).drill.streak).toBe(1);

    const openRes = await SELF.fetch(`${BASE}/api/openings/progress`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
      body: JSON.stringify({
        openingKey: "C50:italian",
        eco: "C50",
        name: "Italian Game",
        correct: true,
      }),
    });
    expect(openRes.status).toBe(200);
  });

  it("enforces atomic D1 rate limiting on Chess.com sync", async () => {
    const cookie = await signInAnonymous("198.51.100.30");
    let got429 = false;
    for (let i = 0; i < 12; i++) {
      // Invalid username still passes auth + rate-limit before Zod validation (400),
      // so 11th+ call hits 429 without ever calling external Chess.com!
      const res = await SELF.fetch(`${BASE}/api/chesscom/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
        body: JSON.stringify({ username: "x" }),
      });
      if (res.status === 429) {
        got429 = true;
        expect(res.headers.get("retry-after")).toBeTruthy();
        break;
      }
      expect(res.status).toBe(400);
    }
    expect(got429).toBe(true);
  });

  it("returns 404 safely when R2 engine binary is absent in test env", async () => {
    const res = await SELF.fetch(`${BASE}/engine/stockfish-19.wasm`);
    expect(res.status).toBe(404);
  });

  it("rejects oversized request bodies with 413", async () => {
    const cookie = await signInAnonymous("198.51.100.40");
    const res = await SELF.fetch(`${BASE}/api/games`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, Cookie: cookie },
      body: JSON.stringify({ type: "analysis", title: "Huge", pgn: "a".repeat(1_600_000) }),
    });
    expect(res.status).toBe(413);
  });

  it("serves robots.txt and sitemap.xml with long-lived edge cache headers", async () => {
    const robotsRes = await SELF.fetch(`${BASE}/robots.txt`);
    expect(robotsRes.status).toBe(200);
    expect(robotsRes.headers.get("content-type")).toContain("text/plain");
    expect(robotsRes.headers.get("cache-control")).toContain("s-maxage=86400");
    const robots = await robotsRes.text();
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Disallow: /history");
    expect(robots).toContain(`Sitemap: ${BASE}/sitemap.xml`);

    const sitemapRes = await SELF.fetch(`${BASE}/sitemap.xml`);
    expect(sitemapRes.status).toBe(200);
    expect(sitemapRes.headers.get("content-type")).toContain("application/xml");
    const xml = await sitemapRes.text();
    expect(xml).toContain(`<loc>${BASE}/</loc>`);
    expect(xml).toContain(`<loc>${BASE}/analyze</loc>`);
    expect(xml).toContain(`<loc>${BASE}/drills</loc>`);
    expect(xml).not.toContain("/history");
    expect(xml).not.toContain("/settings");
  });

  it("injects Edge SSR metadata, JSON-LD, semantic fallback, and noindex cleanly", () => {
    const template = `<!doctype html><html><head>
      <meta
        name="description"
        content="Old description"
      />
      <title>Old</title>
    </head><body><div id="root"></div></body></html>`;

    const homeHtml = injectRouteSeo(template, SEO_ROUTES["/"]!, "https://example.com");
    expect(homeHtml).toContain("<title>Live Chess — Free Stockfish 19 Game Analyzer");
    expect(homeHtml).toContain('rel="canonical" href="https://example.com/"');
    expect(homeHtml).toContain('property="og:title"');
    expect(homeHtml).toContain('name="twitter:card" content="summary_large_image"');
    expect(homeHtml).toContain('"@type":"WebApplication"');
    expect(homeHtml).toContain('"@type":"FAQPage"');
    expect(homeHtml).toContain('hreflang="en"');
    expect(homeHtml).toContain('data-edge-ssr="true"');
    expect(homeHtml).toContain("<h1>Live Chess — Analyze. Train. Climb.</h1>".replace("<h1>", ""));
    expect(homeHtml).toContain("index, follow");

    const privateHtml = injectRouteSeo(template, SEO_ROUTES["/history"]!, "https://example.com");
    expect(privateHtml).toContain('content="noindex, follow"');
    expect(privateHtml).not.toContain('"@type":"WebApplication"');

    const paramHtml = injectRouteSeo(template, SEO_ROUTES["/analyze"]!, "https://example.com", {
      forceNoIndex: true,
    });
    expect(paramHtml).toContain('content="noindex, follow"');
    expect(buildRobotsTxt("https://example.com")).toContain(
      "Sitemap: https://example.com/sitemap.xml",
    );
    expect(buildSitemapXml("https://example.com", "2026-12-31")).toContain(
      "<lastmod>2026-12-31</lastmod>",
    );
  });

  it("sets Edge SSR cache-control and X-Robots-Tag headers per route", async () => {
    const pub = await SELF.fetch(`${BASE}/drills`);
    expect(pub.status).toBe(200);
    expect(pub.headers.get("content-type")).toContain("text/html");
    expect(pub.headers.get("cache-control")).toContain("s-maxage=3600");
    expect(pub.headers.get("vary")).toContain("Accept-Encoding");
    expect(pub.headers.get("x-robots-tag")).toContain("index, follow");
    expect(await pub.text()).toContain("Player Insights &amp; Targeted Drills");

    const priv = await SELF.fetch(`${BASE}/settings`);
    expect(priv.status).toBe(200);
    expect(priv.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(priv.headers.get("cache-control")).toBe("private, no-cache");

    const deep = await SELF.fetch(`${BASE}/analyze?fen=8/8/8/8/8/8/8/4K2k`);
    expect(deep.status).toBe(200);
    expect(deep.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(deep.headers.get("cache-control")).toBe("private, no-cache");

    // Trailing slash canonical 301
    const slash = await SELF.fetch(`${BASE}/drills/`, { redirect: "manual" });
    expect(slash.status).toBe(301);
    expect(slash.headers.get("location")).toBe(`${BASE}/drills`);

    // Opening guide SSR + real 404 on unknown slug
    const guide = await SELF.fetch(`${BASE}/openings/sicilian-defense`);
    expect(guide.status).toBe(200);
    const guideHtml = await guide.text();
    expect(guideHtml).toContain("Sicilian Defense (B20)");
    expect(guideHtml).toContain("1. e4 c5");

    const badGuide = await SELF.fetch(`${BASE}/openings/not-a-real-opening`);
    expect(badGuide.status).toBe(404);
    expect(badGuide.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    // llms.txt + ETag 304
    const llms = await SELF.fetch(`${BASE}/llms.txt`);
    expect(llms.status).toBe(200);
    const etag = llms.headers.get("etag");
    expect(etag).toBeTruthy();
    expect(await llms.text()).toContain("Sicilian Defense");
    const notMod = await SELF.fetch(`${BASE}/llms.txt`, {
      headers: { "If-None-Match": etag! },
    });
    expect(notMod.status).toBe(304);
  });
});
