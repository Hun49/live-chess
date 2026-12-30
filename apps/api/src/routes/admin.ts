import { zValidator } from "@hono/zod-validator";
import {
  deleteAdminUser,
  getAdminOverview,
  listAdminChessComAccounts,
  listAdminEvents,
  listAdminFeedback,
  listAdminUsers,
  updateFeedbackStatus,
} from "@repo/db";
import {
  adminEventsQuerySchema,
  adminFeedbackQuerySchema,
  feedbackStatusUpdateSchema,
  idParamSchema,
} from "@repo/shared";
import { Hono } from "hono";
import { badRequest } from "../lib/errors.js";
import { requireAdmin } from "../middleware/admin.js";
import type { AppEnv } from "../types.js";

export const admin = new Hono<AppEnv>()
  .use("*", requireAdmin())
  .get("/me", (c) => c.json({ user: c.get("user") }))
  .get("/overview", async (c) => {
    const data = await getAdminOverview(c.env.DB);
    return c.json(data);
  })
  .get("/users", async (c) => {
    const users = await listAdminUsers(c.env.DB, 150);
    return c.json({ users });
  })
  .delete("/users/:id", zValidator("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    if (id === c.get("user").id) {
      throw badRequest("You cannot delete your own active admin account.");
    }
    await deleteAdminUser(c.env.DB, id);
    return c.json({ ok: true as const });
  })
  .get("/chesscom", async (c) => {
    const accounts = await listAdminChessComAccounts(c.env.DB);
    return c.json({ accounts });
  })
  .get("/events", zValidator("query", adminEventsQuerySchema), async (c) => {
    const events = await listAdminEvents(c.env.DB, c.req.valid("query"));
    return c.json({ events });
  })
  .get("/feedback", zValidator("query", adminFeedbackQuerySchema), async (c) => {
    const items = await listAdminFeedback(c.env.DB, c.req.valid("query").status);
    return c.json({ feedback: items });
  })
  .patch(
    "/feedback/:id",
    zValidator("param", idParamSchema),
    zValidator("json", feedbackStatusUpdateSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const { status } = c.req.valid("json");
      await updateFeedbackStatus(c.env.DB, id, status);
      return c.json({ ok: true as const });
    },
  );
