import { expect, test } from "vitest";
import { levelOf, titleAt, xpFor } from "./levels.ts";
import { xpRules } from "./rules.ts";

test("every level takes a little more than the one before", () => {
  expect([0, 1, 2, 3, 10].map(xpFor)).toEqual([0, 100, 300, 600, 5_500]);
  for (const level of [1, 2, 3, 10, 47, 500]) {
    expect(levelOf(xpFor(level))).toBe(level);
    expect(levelOf(xpFor(level) - 1)).toBe(level - 1);
  }
});

test("a title stays until the next one", () => {
  const { titles } = xpRules.parse({ titles: "5 Contributor\n 1  Newcomer\n" });
  expect([0, 1, 4, 5, 99].map((level) => titleAt(titles, level))).toEqual([
    ...[undefined, "Newcomer", "Newcomer", "Contributor", "Contributor"],
  ]);
});
