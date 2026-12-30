interface Env {
  API: { fetch(request: Request): Promise<Response> };
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      // Forward same-origin via Cloudflare Service Binding so cookies stay first-party everywhere.
      return env.API.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
