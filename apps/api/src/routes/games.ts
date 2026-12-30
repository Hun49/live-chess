import { zValidator } from "@hono/zod-validator";
import { createGameRow, deleteGameRow, getGameRow, listGamesByUser, renameGameRow } from "@repo/db";
import { createGameSchema, idParamSchema, renameGameSchema } from "@repo/shared";
import { Hono } from "hono";
import { notFound } from "../lib/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { apiRateLimit } from "../middleware/rate-limit.js";
import type { AppEnv } from "../types.js";

export const games = new Hono<AppEnv>()
  .use("*", requireAuth())
  .get("/", async (c) => {
    const list = await listGamesByUser(c.env.DB, c.get("user").id);
    return c.json({ games: list });
  })
  .post(
    "/",
    apiRateLimit({ scope: "games:write", max: 40, windowMs: 60_000, keyBy: "user-or-ip" }),
    zValidator("json", createGameSchema),
    async (c) => {
      const body = c.req.valid("json");
      const game = await createGameRow(c.env.DB, c.get("user").id, body);
      return c.json({ game }, 201);
    },
  )
  .get("/:id", zValidator("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    const game = await getGameRow(c.env.DB, c.get("user").id, id);
    if (!game) throw notFound("Game not found");
    return c.json({ game });
  })
  .patch(
    "/:id",
    apiRateLimit({ scope: "games:write", max: 40, windowMs: 60_000, keyBy: "user-or-ip" }),
    zValidator("param", idParamSchema),
    zValidator("json", renameGameSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const { title } = c.req.valid("json");
      const game = await renameGameRow(c.env.DB, c.get("user").id, id, title);
      if (!game) throw notFound("Game not found");
      return c.json({ game });
    },
  )
  .delete("/:id", zValidator("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    await deleteGameRow(c.env.DB, c.get("user").id, id);
    return c.json({ ok: true as const });
  });
