import { afterAll, expect, test } from "vitest";
import { createBoards } from "../../src/modules/nexus/services/createBoards.ts";
import { openNexus } from "../support/openNexus.ts";

const nexus = await openNexus("boards");
const { projects, tasks, settle, owner, developer, member, serverId } = nexus;
const boards = createBoards(nexus);
const open = await nexus.addProject("OPEN");
const secret = await nexus.addProject("SEC");
await projects.setAnnounced(owner, secret.id, false);
afterAll(nexus.close);

/** Everyone who had one of these tasks gets 50 XP for it. */
async function finish(projectId: string, ...people: string[]): Promise<string> {
  const id = await tasks.create(developer, projectId, nexus.task("Something"), people);
  await tasks.setStatus(developer, id, "done");
  await settle("task", id);
  return id;
}
const old = await finish(open.id, "ada", "bea");
await finish(open.id, "bea", "member");
await finish(open.id, "bea");
await finish(secret.id, "ada");
await finish(secret.id, "ada");
await finish(secret.id, "ada");

const listed = ({ standings }: { standings: { userId: string; xp: number }[] }) =>
  standings.map(({ userId, xp }) => `${userId} ${xp}`);

test("the leaderboard, for everything and for one project", async () => {
  const all = await boards.view(member, null, "ever");
  expect(listed(all)).toEqual(["ada 200", "bea 150", "member 50"]);
  expect(all.own).toEqual({ xp: 50, place: 3 });

  const some = await boards.view(member, "open", "ever");
  expect(listed(some).slice(0, 1)).toEqual(["bea 150"]);
  expect(some).toMatchObject({ own: { xp: 50 }, project: { name: "Project OPEN" } });
  await expect(boards.view(member, "SEC", "ever")).rejects.toThrow("can't find that project");
  expect(await boards.view(developer, "SEC", "ever")).toMatchObject({
    ...{ standings: [{ userId: "ada", xp: 150 }], own: null },
  });
});

test("this month only counts what was done this month", async () => {
  await nexus.client.orm.nexus.XpEntry.where({ serverId, reference: old }).updateAll({
    createdAt: new Date("2026-01-15T00:00:00Z"),
  });
  expect(listed(await boards.view(member, null, "month"))).toEqual([
    ...["ada 150", "bea 100", "member 50"],
  ]);
  expect(listed(await boards.view(member, "OPEN", "month"))).toEqual(["bea 100", "member 50"]);
});
