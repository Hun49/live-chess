import { describe, expect, it } from "vitest";
import {
  buildOpeningSteps,
  describeOpeningMove,
  getOpeningFamilies,
  TOTAL_OPENINGS,
} from "./openings-catalog";

describe("openings catalog", () => {
  it("loads ECO openings grouped into families and branches", () => {
    expect(TOTAL_OPENINGS).toBeGreaterThan(3000);
    const families = getOpeningFamilies();
    expect(families.length).toBeGreaterThan(100);
    expect(families[0]?.isStarter).toBe(true);
  });

  it("builds valid sequential chess steps for the Italian Game", () => {
    const steps = buildOpeningSteps(["e4", "e5", "Nf3", "Nc6", "Bc4"]);
    expect(steps).toHaveLength(5);
    expect(steps[0]?.san).toBe("e4");
    expect(steps[4]?.to).toBe("c4");
    expect(describeOpeningMove(steps[4]!.fenBefore, steps[4]!.san)).toContain("f7");
  });
});
