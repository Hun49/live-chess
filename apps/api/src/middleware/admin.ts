import { createAuth } from "@repo/auth";
import { isUserAdmin } from "@repo/db";
import { createMiddleware } from "hono/factory";
import { forbidden, unauthorized } from "../lib/errors.js";
import type { AppEnv } from "../types.js";

export function requireAdmin() {
  return createMiddleware<AppEnv>(async (c, next) => {
    const auth = createAuth(c.env, c.req.url);
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session?.user) throw unauthorized();
    const allowed = await isUserAdmin(c.env.DB, session.user.id);
    if (!allowed) throw forbidden("Admin access required");
    const rawAnon = (session.user as { isAnonymous?: boolean | null }).isAnonymous;
    c.set("user", {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      isAnonymous: rawAnon ?? false,
    });
    await next();
  });
}
