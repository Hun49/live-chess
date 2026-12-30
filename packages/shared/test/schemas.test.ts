import { describe, expect, it } from "vitest";
import {
  authSignInSchema,
  authSignUpSchema,
  chessComUsernameSchema,
  createGameSchema,
  harvestDrillsSchema,
} from "../src/index.js";

describe("@repo/shared schemas", () => {
  it("validates Chess.com usernames strictly", () => {
    expect(chessComUsernameSchema.safeParse("Hikaru").success).toBe(true);
    expect(chessComUsernameSchema.safeParse("player_99-a").success).toBe(true);
    expect(chessComUsernameSchema.safeParse("a").success).toBe(false);
    expect(chessComUsernameSchema.safeParse("bad/user?x=1").success).toBe(false);
    expect(chessComUsernameSchema.safeParse("../admin").success).toBe(false);
  });

  it("rejects oversized or empty PGNs", () => {
    expect(createGameSchema.safeParse({ pgn: "" }).success).toBe(false);
    expect(createGameSchema.safeParse({ pgn: "1. e4 e5 1-0", title: "Test" }).success).toBe(true);
    expect(createGameSchema.safeParse({ pgn: "a".repeat(400_001) }).success).toBe(false);
  });

  it("validates drill harvest UCI coordinates", () => {
    const ok = harvestDrillsSchema.safeParse({
      source: "analysis",
      title: "Opera Game",
      items: [
        {
          ply: 10,
          fenBefore: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
          playedSan: "e5",
          playedUci: "e7e5",
          bestSan: "c5",
          bestUci: "c7c5",
          color: "b",
          classification: "mistake",
          winLoss: 8.5,
        },
      ],
    });
    expect(ok.success).toBe(true);

    const bad = harvestDrillsSchema.safeParse({
      source: "analysis",
      title: "Bad",
      items: [
        {
          ply: 10,
          fenBefore: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
          playedSan: "e5",
          playedUci: "e7e5",
          bestSan: "c5",
          bestUci: "javascript:alert(1)",
          color: "b",
          classification: "blunder",
          winLoss: 30,
        },
      ],
    });
    expect(bad.success).toBe(false);
  });

  it("validates auth forms with Zod v4 email rules", () => {
    expect(
      authSignUpSchema.safeParse({ name: "Hun", email: "hun@example.com", password: "password123" })
        .success,
    ).toBe(true);
    expect(
      authSignUpSchema.safeParse({ name: "Hun", email: "not-an-email", password: "password123" })
        .success,
    ).toBe(false);
    expect(
      authSignUpSchema.safeParse({ name: "Hun", email: "hun@example.com", password: "short" })
        .success,
    ).toBe(false);
    expect(authSignInSchema.safeParse({ email: "hun@example.com", password: "x" }).success).toBe(
      true,
    );
  });
});
