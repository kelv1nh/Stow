import { describe, expect, it } from "vitest";
import {
  GOAL_TEMPLATES,
  getGoalTemplate,
  recommendedMonthlyContribution,
} from "./goalTemplates";

describe("GOAL_TEMPLATES", () => {
  it("covers emergency fund, vacation, house deposit and education", () => {
    const ids = GOAL_TEMPLATES.map((t) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining(["emergency-fund", "vacation", "home-deposit", "education"]),
    );
  });

  it("has unique ids", () => {
    const ids = GOAL_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every template a recommended amount, timeframe, progress label and tip", () => {
    for (const template of GOAL_TEMPLATES) {
      expect(Number(template.targetAmount)).toBeGreaterThan(0);
      expect(template.recommendedMonths).toBeGreaterThan(0);
      expect(template.progressLabel.trim()).not.toBe("");
      expect(template.tip.trim()).not.toBe("");
    }
  });

  it("uses a progress label specific to each goal type", () => {
    const labels = GOAL_TEMPLATES.map((t) => t.progressLabel);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe("getGoalTemplate", () => {
  it("returns the template for a known id", () => {
    expect(getGoalTemplate("vacation")?.name).toBe("Vacation");
  });

  it("returns undefined for an unknown id", () => {
    expect(getGoalTemplate("unknown")).toBeUndefined();
  });
});

describe("recommendedMonthlyContribution", () => {
  it("divides the target by the number of months", () => {
    expect(recommendedMonthlyContribution("1200", 12)).toBe(100);
  });

  it("returns null for non-positive or non-finite inputs", () => {
    expect(recommendedMonthlyContribution("0", 12)).toBeNull();
    expect(recommendedMonthlyContribution("abc", 12)).toBeNull();
    expect(recommendedMonthlyContribution("100", 0)).toBeNull();
  });
});
