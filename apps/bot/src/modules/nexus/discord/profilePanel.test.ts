import { expect, test } from "vitest";
import type { ProfileView } from "../services/createProfiles.ts";
import { profilePanel } from "./profilePanel.ts";

/** Everything that can be read or pressed in a panel. */
const show = (panel: { toJSON(): unknown }) => JSON.stringify(panel.toJSON());

const profile: ProfileView = {
  ...{ userId: "1", xp: 360, level: 2, title: "Newcomer", place: 1, bio: "", notes: [], teams: [] },
  ...{ done: new Map(), isOwn: false, canClear: false },
};
const person = { name: "Ada", picture: "https://cdn.discordapp.com/embed/avatars/0.png" };

test("a profile shows what people wrote as it is, and only buttons that work", () => {
  const bio = "Look [here](https://evil.example)";
  const done = new Map([["report", 1] as const, ["task", 12] as const, ["chat", 30] as const]);
  const text = show(profilePanel({ ...profile, bio, done, canClear: true }, person));
  expect(text).toContain("> Look \\\\[here\\\\]");
  expect(text).toContain("1 accepted report, 12 finished tasks");
  expect(text).toContain("240 XP to level 3");
  expect(text).toContain("profile.clear:1");
  expect(show(profilePanel(profile, person))).not.toContain("custom_id");
  const own = { ...profile, isOwn: true, notes: ["**GitHub:** octocat"] };
  expect(show(profilePanel(own, person))).toMatch(/GitHub.*octocat.*profile\.edit/);
});
