import { resolveRouteSeo } from "@repo/shared/seo";
import { useEffect } from "react";
import { useLocation } from "@tanstack/react-router";

function setMeta(attr: "name" | "property", key: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

/** Keeps document title, description, canonical, robots, and OG/Twitter tags synced on SPA navigation. */
export function RouteSeo() {
  const location = useLocation();

  useEffect(() => {
    const pathname =
      location.pathname.length > 1 && location.pathname.endsWith("/")
        ? location.pathname.slice(0, -1)
        : location.pathname;
    const entry = resolveRouteSeo(pathname) ?? resolveRouteSeo("/")!;
    const origin = window.location.origin;
    const canonicalUrl = `${origin}${entry.path === "/" ? "/" : entry.path}`;
    const hasAnalyzeParams =
      pathname === "/analyze" &&
      (location.searchStr?.includes("fen=") || location.searchStr?.includes("game="));
    const robots =
      entry.indexable && !hasAnalyzeParams
        ? "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"
        : "noindex, follow";

    document.title = entry.title;
    setMeta("name", "description", entry.description);
    setMeta("name", "robots", robots);
    setMeta("property", "og:title", entry.title);
    setMeta("property", "og:description", entry.description);
    setMeta("property", "og:url", canonicalUrl);
    setMeta("property", "og:image", `${origin}/og-image.png`);
    setMeta("name", "twitter:card", "summary_large_image");
    setMeta("name", "twitter:title", entry.title);
    setMeta("name", "twitter:description", entry.description);
    setMeta("name", "twitter:image", `${origin}/og-image.png`);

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
