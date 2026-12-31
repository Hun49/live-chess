import { useEffect } from "react";
import { useLocation } from "@tanstack/react-router";

const CLIENT_SEO: Record<string, { title: string; description: string; indexable: boolean }> = {
  "/": {
    title: "Live Chess — Free Stockfish 19 Game Analyzer, Trainer & Opening Coach",
    description:
      "Analyze Chess.com games with Stockfish 19, train against realistic Elo bots, scan 0–100 games for weaknesses, drill blunders, and master openings.",
    indexable: true,
  },
  "/analyze": {
    title: "Game Analyzer — Stockfish 19 Deep Review | Live Chess",
    description:
      "Paste any PGN, load a FEN, or sync Chess.com games for fast Stockfish 19 review with accuracy scores, eval bars, threat radar, and move explanations.",
    indexable: true,
  },
  "/train": {
    title: "Train vs Bots — Realistic Elo Sparring | Live Chess",
    description:
      "Play chess against Elo-calibrated Stockfish 19 bots from beginner to master strength, practice custom positions, and review every game after checkmate.",
    indexable: true,
  },
  "/drills": {
    title: "Player Insights & Blunder Drills — Fix Your Weaknesses | Live Chess",
    description:
      "Scan 0–100 games to reveal strengths, leaks, phase accuracy, and blown wins, then drill your own past mistakes or 32 starter tactical patterns.",
    indexable: true,
  },
  "/openings": {
    title: "Opening Trainer & Personal Explorer — 3,865 ECO Lines | Live Chess",
    description:
      "Learn and drill 3,865 chess openings interactively with progress tracking, personal game explorer leak detection, and coach-guided move testing.",
    indexable: true,
  },
  "/setup": {
    title: "Board Editor & Custom FEN Setup | Live Chess",
    description:
      "Build any chess position with click-to-place and legal drag-to-move editing, copy or load FEN strings, then analyze or play it against Stockfish 19.",
    indexable: true,
  },
  "/history": {
    title: "Game History | Live Chess",
    description:
      "Review, search, rename, and reopen your saved Live Chess training and analysis sessions.",
    indexable: false,
  },
  "/settings": {
    title: "Settings & Chess.com Sync | Live Chess",
    description:
      "Configure Live Chess theme, Stockfish engine mode, coach voice, and Chess.com account sync.",
    indexable: false,
  },
};

function setMeta(attr: "name" | "property", key: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

/** Keeps document title, description, canonical, robots, and OG tags synchronized on SPA navigation. */
export function RouteSeo() {
  const location = useLocation();

  useEffect(() => {
    const pathname =
      location.pathname.length > 1 && location.pathname.endsWith("/")
        ? location.pathname.slice(0, -1)
        : location.pathname;
    const entry = CLIENT_SEO[pathname] ?? CLIENT_SEO["/"];
    const origin = window.location.origin;
    const canonicalUrl = `${origin}${pathname === "/" ? "/" : pathname}`;
    const hasAnalyzeParams =
      pathname === "/analyze" &&
      (location.searchStr?.includes("fen=") || location.searchStr?.includes("game="));
    const robots =
      entry.indexable && !hasAnalyzeParams
        ? "index, follow, max-image-preview:large"
        : "noindex, follow";

    document.title = entry.title;
    setMeta("name", "description", entry.description);
    setMeta("name", "robots", robots);
    setMeta("property", "og:title", entry.title);
    setMeta("property", "og:description", entry.description);
    setMeta("property", "og:url", canonicalUrl);
    setMeta("name", "twitter:title", entry.title);
    setMeta("name", "twitter:description", entry.description);

    let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement("link");
      link.setAttribute("rel", "canonical");
      document.head.appendChild(link);
    }
    link.setAttribute("href", canonicalUrl);
  }, [location.pathname, location.searchStr]);

  return null;
}
