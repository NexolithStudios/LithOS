import { afterAll, expect, test } from "vitest";
import { openNexus } from "../support/openNexus.ts";

const nexus = await openNexus("ledger");
const { reports, tasks, testing, ledger, settle, xpOf, owner, developer, member, bug, task } =
  nexus;
const project = await nexus.addProject("XP");
await nexus.projects.setChannel(owner, project.id, "testing", "tests");
afterAll(nexus.close);

const send = (userId: string, kind: "bug" | "idea" = "bug") =>
  reports.send(nexus.actor(userId), project.id, bug("Boss is stuck", { kind }));

test("the same report never pays twice", async () => {
  const id = await send("ada");
  await settle("report", id);
  expect(await xpOf("ada")).toBe(0);

  await reports.accept(developer, id);
  await Promise.all(Array.from({ length: 5 }, () => settle("report", id)));
  await settle("report", id);
  expect(await xpOf("ada")).toBe(40);

  await reports.finish(developer, id);
  await Promise.all([settle("report", id), settle("report", id)]);
  expect(await xpOf("ada")).toBe(60);
});

test("a report that turns out to be wrong takes its XP with it", async () => {
  const id = await send("bea");
  await reports.accept(developer, id);
  await settle("report", id);
  await reports.decline(developer, id, "That's on purpose.");
  await settle("report", id);
  expect(await xpOf("bea")).toBe(0);

  await reports.reopen(developer, id);
  await reports.finish(developer, id);
  await settle("report", id);
  expect(await xpOf("bea")).toBe(60);
  await reports.reopen(developer, id);
  await settle("report", id);
  expect(await xpOf("bea")).toBe(0);
});

test("jobs can come in any order", async () => {
  const id = await send("cleo");
  await reports.accept(developer, id);
  // One job for each change, but both run when the report is already declined.
  await reports.decline(developer, id, "Not a bug.");
  await Promise.all([settle("report", id), settle("report", id)]);
  expect(await xpOf("cleo")).toBe(0);
});

test("a suggestion pays more when it ships", async () => {
  const id = await send("dora", "idea");
  await reports.accept(developer, id);
  await settle("report", id);
  expect(await xpOf("dora")).toBe(40);
  await reports.finish(developer, id);
  await settle("report", id);
  expect(await xpOf("dora")).toBe(100);
});

test("a task pays everyone who has it, and follows them", async () => {
  const id = await tasks.create(developer, project.id, task("Add pets"), ["eve", "finn"]);
  await settle("task", id);
  expect(await xpOf("eve")).toBe(0);
  await tasks.setStatus(developer, id, "done");
  await settle("task", id);
  expect([await xpOf("eve"), await xpOf("finn")]).toEqual([50, 50]);

  await tasks.assignTo(developer, id, ["finn", "gus"]);
  await settle("task", id);
  expect([await xpOf("eve"), await xpOf("finn"), await xpOf("gus")]).toEqual([0, 50, 50]);
  await tasks.setStatus(developer, id, "doing");
  await settle("task", id);
  expect([await xpOf("finn"), await xpOf("gus")]).toEqual([0, 0]);
});

test("two people on many tasks at once", async () => {
  const ids = await Promise.all(
    [1, 2, 3, 4, 5, 6, 7, 8].map((number) => {
      const people = number % 2 ? ["hal", "ida"] : ["ida", "hal"];
      return tasks.create(developer, project.id, task(`Task ${number}`), people);
    }),
  );
  for (const id of ids) await tasks.setStatus(developer, id, "done");
  await Promise.all(ids.map((id) => settle("task", id)));
  expect([await xpOf("hal"), await xpOf("ida")]).toEqual([400, 400]);
});

test("test feedback pays once, however often it is changed", async () => {
  await nexus.teams.setMember(owner, project.id, "tess", { role: "tester", title: null });
  const tess = nexus.actor("tess");
  const id = await testing.start(developer, project.id, { version: "2.0", goals: "The boss" });
  await testing.respond(tess, id, { rating: 4, notes: "Fun" });
  await settle("session", id);
  await testing.respond(tess, id, { rating: 5, notes: "Great" });
  await settle("session", id);
  expect(await xpOf("tess")).toBe(30);
});

test("whoever is timed out gets it afterwards", async () => {
  const id = await send("tim");
  await reports.accept(developer, id);
  const until = new Date(Date.now() + 60 * 60_000);
  const work = { kind: "report", id } as const;
  await ledger.settle(work, (_, userId) => Promise.resolve(userId === "tim" ? until : null));
  expect(await xpOf("tim")).toBe(0);
  const jobs = await nexus.client.orm.platform.Job.where({ kind: "nexus.settleWork" }).all();
  expect(jobs.filter(({ payload }) => JSON.stringify(payload).includes(id))).toMatchObject([
    { runAt: until },
  ]);
  await ledger.settle(work, () => Promise.resolve(null));
  expect(await xpOf("tim")).toBe(40);
});

test("a new level is announced once", async () => {
  const id = await send("lea", "idea");
  await reports.finish(developer, id);
  await settle("report", id);
  await reports.reopen(developer, id);
  await settle("report", id);
  await reports.finish(developer, id);
  await settle("report", id);
  expect(await xpOf("lea")).toBe(100);
  const jobs = await nexus.client.orm.platform.Job.where({ kind: "nexus.announceLevel" }).all();
  const news = jobs.filter(({ payload }) => JSON.stringify(payload).includes('"lea"'));
  expect(news).toMatchObject([{ payload: { serverId: nexus.serverId, userId: "lea", level: 1 } }]);
});

test("what was done before there was XP can still count", async () => {
  const id = await send(member.userId);
  await reports.accept(developer, id);
  const done = await tasks.create(developer, project.id, task("An old one"), ["olga"]);
  await tasks.setStatus(developer, done, "done");
  const waiting = await send("olga");

  const all = await nexus.core.credits.all();
  expect(all).toEqual(
    expect.arrayContaining([
      { kind: "report", id },
      { kind: "task", id: done },
    ]),
  );
  expect(all).not.toContainEqual({ kind: "report", id: waiting });
  for (const work of all.filter((one) => [id, done].includes(one.id))) await ledger.settle(work);
  expect([await xpOf(member.userId), await xpOf("olga")]).toEqual([40, 50]);
});
