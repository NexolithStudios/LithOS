import { afterAll, expect, test } from "vitest";
import { createProfiles } from "../../src/modules/nexus/services/createProfiles.ts";
import { openNexus } from "../support/openNexus.ts";

const nexus = await openNexus("profiles");
const { projects, reports, tasks, settle, owner, developer, member } = nexus;
const profiles = createProfiles(nexus, nexus.rules, [
  (userId) => Promise.resolve(userId === "member" ? "**GitHub:** octocat" : undefined),
]);
const open = await nexus.addProject("OPEN");
const secret = await nexus.addProject("SEC");
await projects.setAnnounced(owner, secret.id, false);
await nexus.teams.setMember(owner, secret.id, "ada", { role: "tester", title: null });
await nexus.teams.setMember(owner, open.id, "ada", { role: "developer", title: "3D artist" });
afterAll(nexus.close);

const bug = await reports.send(nexus.actor("ada"), open.id, nexus.bug("Boss is stuck"));
await reports.finish(developer, bug);
await settle("report", bug);
const task = await tasks.create(developer, secret.id, nexus.task("Add pets"), ["ada", "member"]);
await tasks.setStatus(developer, task, "done");
await settle("task", task);

test("a profile shows what someone did, but no secrets", async () => {
  const view = await profiles.view(member, "ada");
  expect(view).toMatchObject({ xp: 110, level: 1, title: "Newcomer", place: 1, isOwn: false });
  expect(Object.fromEntries(view.done)).toEqual({ report: 1, fix: 1, task: 1 });
  expect(view.teams).toEqual([{ project: "Project OPEN", role: "3D artist" }]);
  expect((await profiles.view(developer, "ada")).teams).toHaveLength(2);

  const own = await profiles.view(member, "member");
  expect(own).toMatchObject({ xp: 50, place: 2, isOwn: true, notes: ["**GitHub:** octocat"] });
  const nobody = await profiles.view(member, "nobody");
  expect(nobody).toMatchObject({ xp: 0, level: 0, title: undefined, place: null, notes: [] });
});

test("everyone writes their own text, and moderators can delete it", async () => {
  await profiles.setBio(member, "member", "  I break\n things. ");
  expect(await profiles.view(developer, "member")).toMatchObject({
    ...{ bio: "I break things.", canClear: false },
  });
  await expect(profiles.setBio(developer, "member", "")).rejects.toThrow("moderate members");
  await expect(profiles.setBio(owner, "member", "I am silly.")).rejects.toThrow("Only they");
  expect(await profiles.view(owner, "member")).toMatchObject({ canClear: true });
  await profiles.setBio(owner, "member", "");
  expect(await profiles.view(owner, "member")).toMatchObject({ bio: "", canClear: false, xp: 50 });
});
