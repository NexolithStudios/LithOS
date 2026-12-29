import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { Refusal } from "../../src/platform/access/refusal.ts";
import { openSentinel } from "../support/openSentinel.ts";

const sentinel = await openSentinel("moderation");
const { client, enforcer, moderation, settings, book, owner, mod, member, actor } = sentinel;
const { serverId } = sentinel;
afterAll(sentinel.close);
beforeEach(() => {
  vi.clearAllMocks();
});

const about = (memberId: string, reason = "Spam") => ({ memberId, reason, minutes: null });
const warn = (memberId: string, points = 1) =>
  moderation.punish(mod, { ...about(memberId), kind: "warning", points });
const casesOf = (memberId: string) => book.ofMember(serverId, memberId);

test("a ban is saved first, then told, then carried out", async () => {
  const steps: string[] = [];
  enforcer.tell.mockImplementationOnce(async () => {
    steps.push(`told ${(await casesOf("bob"))[0]?.status}`);
    return true;
  });
  enforcer.carryOut.mockImplementationOnce(() => {
    steps.push("banned");
    return Promise.resolve();
  });
  const { done } = await moderation.punish(mod, { ...about("bob"), kind: "ban", minutes: 1_440 });
  expect(steps).toEqual(["told attempted", "banned"]);
  expect(done).toMatchObject({ kind: "ban", status: "active", told: true, moderatorId: "mod" });

  const [entry] = await sentinel.audit.latest(serverId, 1);
  expect(entry?.summary).toBe(`banned <@bob> (case ${done.number}): Spam`);
  const jobs = await client.orm.platform.Job.where({ kind: "sentinel.endCase" }).all();
  expect(jobs.map(({ runAt }) => runAt)).toContainEqual(done.expiresAt);
});

test("cases opened at the same moment get different numbers", async () => {
  await Promise.all(Array.from({ length: 8 }, () => warn("ada")));
  const numbers = (await casesOf("ada")).map(({ number }) => number);
  expect(new Set(numbers).size).toBe(8);
});

test("nobody can act on someone who isn't below them, or without permission", async () => {
  const before = await client.orm.sentinel.Case.where({ serverId }).all();
  const kick = { ...about("admin"), kind: "kick" } as const;
  await expect(moderation.punish(mod, kick)).rejects.toThrow("below yours");
  await expect(moderation.punish(mod, { ...kick, memberId: "mod" })).rejects.toThrow("yourself");
  await expect(moderation.punish(mod, { ...kick, memberId: "gone" })).rejects.toThrow("aren't in");
  const endless = { ...about("bob"), kind: "timeout" } as const;
  await expect(moderation.punish(mod, endless)).rejects.toThrow("needs an end");
  await expect(moderation.punish(member, kick)).rejects.toThrow("kick and ban members");
  await expect(moderation.history(member, "bob")).rejects.toThrow("moderate members");

  await sentinel.editor.setOverride(
    owner,
    { subjectType: "member", subjectId: "mod" },
    "members.remove",
    false,
  );
  await expect(moderation.punish(mod, { ...kick, memberId: "bob" })).rejects.toThrow(
    "kick and ban",
  );
  await sentinel.editor.setOverride(
    owner,
    { subjectType: "member", subjectId: "mod" },
    "members.remove",
    null,
  );
  expect(enforcer.carryOut).not.toHaveBeenCalled();
  expect(await client.orm.sentinel.Case.where({ serverId }).all()).toHaveLength(before.length);
});

test("when Discord refuses, the case says so and the member's message goes away", async () => {
  enforcer.carryOut.mockRejectedValueOnce(new Refusal("Discord didn't let me do that."));
  const kick = moderation.punish(mod, { ...about("bob"), kind: "kick" });
  await expect(kick).rejects.toThrow("didn't let me");
  expect(enforcer.untell).toHaveBeenCalledTimes(1);
  const [found] = await casesOf("bob");
  expect(found).toMatchObject({ kind: "kick", status: "attempted" });
  expect(found?.events.at(-1)?.summary).toContain("Discord refused");
});

test("someone who may not ban can't cause a ban with many points either", async () => {
  const careful = await openSentinel("trial");
  const { moderation, settings, owner, mod } = careful;
  await settings.addStep(owner, { points: 3, days: 30, kind: "ban", minutes: null });
  const subject = { subjectType: "member", subjectId: "mod" } as const;
  await careful.editor.setOverride(owner, subject, "members.remove", false);
  const warning = { ...about("ada"), kind: "warning", points: 100 } as const;
  const { done, next, problem } = await moderation.punish(mod, warning);
  expect([done.status, next]).toEqual(["done", undefined]);
  expect(problem).toContain("kick and ban members");
  await careful.close();
});

test("warnings add up to what the settings say, once per step", async () => {
  const strict = await openSentinel("steps");
  const { moderation, owner, mod } = strict;
  const step = { points: 3, days: 30, kind: "timeout", minutes: 60 } as const;
  await strict.settings.addStep(owner, step);
  const warning = { ...about("ada"), kind: "warning" } as const;
  const kinds: (string | undefined)[] = [];
  for (const points of [2, 1, 1]) {
    kinds.push((await moderation.punish(mod, { ...warning, points })).next?.kind);
  }
  expect(kinds).toEqual([undefined, "timeout", undefined]);

  await strict.settings.addStep(owner, { ...step, points: 5, kind: "ban", minutes: null });
  strict.enforcer.carryOut.mockResolvedValueOnce(undefined);
  strict.enforcer.carryOut.mockRejectedValueOnce(new Refusal("Not possible."));
  const { done, next, problem } = await moderation.punish(mod, { ...warning, points: 1 });
  expect([done.status, next, problem]).toEqual(["done", undefined, "Not possible."]);
  await strict.close();
});

test("a longer timeout replaces the earlier one, which then can't end it", async () => {
  const timeout = { ...about("ada"), kind: "timeout" } as const;
  const { done: first } = await moderation.punish(mod, { ...timeout, minutes: 60 });
  const { done: second } = await moderation.punish(mod, { ...timeout, minutes: 1_440 });
  expect((await book.load(first.id))?.status).toBe("done");
  await moderation.end(first.id);
  expect((await book.load(second.id))?.status).toBe("active");

  const { done: ban } = await moderation.punish(mod, { ...about("bob"), kind: "ban", minutes: 60 });
  await moderation.end(ban.id);
  expect(enforcer.undo).toHaveBeenCalledTimes(1);
  expect(await book.load(ban.id)).toMatchObject({ status: "done" });
});

test("taking a case back undoes it, and stays in its history", async () => {
  const { done } = await moderation.punish(mod, { ...about("bob"), kind: "ban" });
  await moderation.changeReason(mod, done.id, "Spam in three channels");
  await moderation.revoke(mod, done.id, "It was his brother");
  await expect(moderation.revoke(mod, done.id, "Again")).rejects.toThrow("already taken back");
  expect(enforcer.undo).toHaveBeenCalledTimes(1);
  const found = await moderation.find(mod, done.number);
  expect(found.status).toBe("revoked");
  expect(found.events.map(({ summary, before, after }) => [summary, before, after])).toEqual([
    ["opened the case", null, null],
    ["changed the reason", "Spam", "Spam in three channels"],
    ["took it back", null, "It was his brother"],
  ]);
});

test("moderators can't change a case about themselves", async () => {
  const boss = actor("admin", "mods");
  const { done } = await moderation.punish(boss, { ...about("mod"), kind: "warning", points: 1 });
  await expect(moderation.revoke(mod, done.id, "Never happened")).rejects.toThrow("about you");
});

test("unbanning works without a case, but only for people who are banned", async () => {
  const stranger = "123456789012345678";
  await expect(moderation.unban(mod, "ada", "Sorry")).rejects.toThrow("paste their user ID");
  await expect(moderation.unban(mod, stranger, "Sorry")).rejects.toThrow("aren't banned");
  enforcer.findBan.mockResolvedValueOnce({ reason: "Raid" });
  const found = await moderation.unban(mod, stranger, "Sorry");
  expect(found).toMatchObject({
    kind: "ban",
    status: "revoked",
    reason: "Raid",
    moderatorId: null,
  });
});

test("messages are forgotten long after a case is closed", async () => {
  const evidence = { text: "Buy now", link: "https://discord.com/channels/1/2/3" };
  const { done } = await moderation.punish(mod, { ...about("ada"), kind: "warning", evidence });
  await book.forgetEvidence();
  expect((await book.load(done.id))?.evidence).toEqual(evidence);
  const closedAt = new Date(Date.now() - 91 * 24 * 60 * 60_000);
  await client.orm.sentinel.Case.where({ id: done.id }).updateFirst({ closedAt });
  await book.forgetEvidence();
  expect((await book.load(done.id))?.evidence).toBeNull();
});

test("the settings keep one step per number of points", async () => {
  await expect(settings.view(mod)).rejects.toThrow("change settings");
  await settings.addStep(owner, { points: 3, days: 30, kind: "kick", minutes: null });
  await settings.addStep(owner, { points: 3, days: 7, kind: "ban", minutes: null });
  await settings.setChannel(owner, "500");
  const { steps, channelId } = await settings.view(owner);
  expect(steps).toMatchObject([{ points: 3, days: 7, kind: "ban" }]);
  expect(channelId).toBe("500");
  await settings.removeStep(owner, steps[0]?.id ?? "");
  expect((await settings.view(owner)).steps).toEqual([]);
});
