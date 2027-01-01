import { expect, test } from "vitest";
import type { Board } from "../services/createBoards.ts";
import { leaderboardPanel } from "./leaderboardPanel.ts";

/** Everything that can be read or pressed in a panel. */
const show = (panel: { toJSON(): unknown }) => JSON.stringify(panel.toJSON());

test("the leaderboard skips people who left, also when it counts places", () => {
  const standings = Array.from({ length: 14 }, (_, index) => ({
    ...{ userId: `user${index}`, xp: 140 - index * 10 },
  }));
  const board: Board = {
    ...{ standings, own: { xp: 10, place: 14 }, period: "ever" },
    project: { id: "p", name: "Pets" },
  };
  const text = show(leaderboardPanel(board, new Set(["user0", "user3"])));
  expect(text).toContain("1. <@user1> · 130 XP\\n2. <@user2> · 120 XP\\n3. <@user4> · 100 XP");
  expect(text).not.toContain("<@user12>");
  expect(text).toContain("You are #12 with 10 XP");
  expect(text).toContain("leaderboard.show:month:p");
  const top = { ...board, own: { xp: 140, place: 1 }, project: null };
  expect(show(leaderboardPanel(top, new Set()))).not.toContain("You are");
  expect(show(leaderboardPanel({ ...top, standings: [], own: null }, new Set()))).toContain(
    "Nobody",
  );
});
