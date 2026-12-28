import { expect, test } from "vitest";
import { stepReached, type Step } from "./escalation.ts";
import { obstacle, type Situation } from "./rank.ts";

const situation: Situation = {
  actor: { userId: "mod", rank: 5 },
  bot: { userId: "bot", rank: 9, can: ["warning", "timeout", "ban"] },
  member: { userId: "ada", rank: 1, isAdministrator: false },
};
const member = { userId: "ada", rank: 1, isAdministrator: false };

test("rank decides who can act on whom", () => {
  expect(obstacle("ban", situation)).toBeUndefined();
  expect(obstacle("ban", { ...situation, member: { ...member, rank: 5 } })).toContain("yours");
  expect(obstacle("ban", { ...situation, member: { ...member, userId: "mod" } })).toContain(
    "yourself",
  );
  const owner = { userId: "boss", rank: Infinity };
  expect(obstacle("ban", { ...situation, member: { ...member, ...owner } })).toContain("owner");
  const above = { ...situation, actor: owner, member: { ...member, rank: 9 } };
  expect(obstacle("ban", above)).toContain("below mine");
});

test("what Discord would refuse is said beforehand", () => {
  expect(obstacle("kick", situation)).toContain("permission for a kick");
  const administrator = { ...situation, member: { ...member, isAdministrator: true } };
  expect(obstacle("timeout", administrator)).toContain("administrators");
  expect(obstacle("warning", administrator)).toBeUndefined();
  const gone = { ...situation, member: undefined };
  expect(obstacle("timeout", gone)).toContain("aren't in this server");
  expect(obstacle("ban", gone)).toBeUndefined();
});

test("a warning reaches the strictest step it crosses, but none twice", () => {
  const steps: Step[] = [
    { points: 3, days: 30, kind: "timeout", minutes: 60 },
    { points: 5, days: 30, kind: "ban", minutes: null },
    { points: 4, days: 7, kind: "kick", minutes: null },
  ];
  const now = new Date("2026-12-28T12:00:00Z");
  const daysAgo = (days: number, points: number) => ({
    points,
    createdAt: new Date(now.getTime() - days * 24 * 60 * 60_000),
  });
  const reached = (points: number, ...earlier: ReturnType<typeof daysAgo>[]) =>
    stepReached(steps, earlier, { points, createdAt: now })?.kind;

  expect(reached(1, daysAgo(1, 1))).toBeUndefined();
  expect(reached(1, daysAgo(1, 2))).toBe("timeout");
  expect(reached(1, daysAgo(10, 3))).toBeUndefined();
  expect(reached(1, daysAgo(1, 3))).toBe("kick");
  expect(reached(4, daysAgo(1, 1))).toBe("ban");
  expect(reached(1, daysAgo(31, 9), daysAgo(29, 1))).toBeUndefined();
});
