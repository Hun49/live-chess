import { expect, test } from "@playwright/test";

test.describe("Live Chess smoke & security checks", () => {
  test("renders overview with crossOriginIsolated and zero CSP violations", async ({ page }) => {
    const violations: string[] = [];
    page.on("pageerror", (err) => violations.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" && /Content Security Policy/i.test(msg.text())) {
        violations.push(msg.text());
      }
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: /chess workstation/i })).toBeVisible();

    const isolated = await page.evaluate(() => window.crossOriginIsolated);
    expect(isolated).toBe(true);
    expect(violations).toEqual([]);
  });

  test("navigates across lazy routes cleanly", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Openings" }).click();
    await expect(page.getByText(/ECO/i).first()).toBeVisible();

    await page.getByRole("link", { name: "Drills" }).click();
    await expect(page.getByText(/Blunder Gym|Drills/i).first()).toBeVisible();

    await page.getByRole("link", { name: "Setup" }).click();
    await expect(page.getByText(/Board|Setup/i).first()).toBeVisible();

    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByText(/Engine build/i)).toBeVisible();
  });
});
