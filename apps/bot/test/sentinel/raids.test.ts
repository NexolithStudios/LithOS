import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { Refusal } from "../../src/platform/access/refusal.ts";
import { openRules } from "../support/openRules.ts";

const sentinel = await openRules("raids");
const { client, ruleBook, gate, raids, guard, joins, jobsOf, told, owner, mod, member, serverId } =
  sentinel;
afterAll(sentinel.close);
beforeEach(() => {
  vi.clearAllMocks();
});

const MINUTE_MS = 60_000;
const latestRaid = async () => {
  const [latest] = await client.orm.sentinel.Raid.where({ serverId })
    .orderBy((raid) => raid.id.desc())
    .all();
  return latest ? raids.load(latest.id) : undefined;
};
const crowd = (name: string, count: number) =>
  Promise.all(
    Array.from({ length: count }, (_, index) => gate.joined(joins(`${name} ${index}`, 400))),
  );
const held = () => guard.giveRole.mock.calls.map(([, memberId]) => memberId);

test("young accounts wait until they are old enough, or until staff let them in", async () => {
  await ruleBook.setHoldingRole(owner, "9");
  await ruleBook.setMode(owner, "gate", "watch");
  await gate.joined(joins("young", 2));
  await gate.joined(joins("old", 30));
  expect(guard.giveRole).not.toHaveBeenCalled();
  const [seen, ...others] = await jobsOf("sentinel.showYoung");
  expect(seen?.payload).toMatchObject({ memberId: "young", why: "the account is 2 days old" });
  expect(others).toEqual([]);

  await ruleBook.setMode(owner, "gate", "enforce");
  const newcomer = joins("new", 0);
  await gate.joined(newcomer);
  // After a restart, the bot looks at everyone who joined lately once more.
  await gate.checkAge(newcomer);
  expect(guard.giveRole).toHaveBeenCalledTimes(1);
  expect(guard.giveRole).toHaveBeenCalledWith(
    ...[serverId, "new", "9", "Young accounts: the account is new"],
  );
  const [release] = await jobsOf("sentinel.release");
  expect(release?.runAt.getTime()).toBe(newcomer.accountSince.getTime() + 7 * 24 * 60 * MINUTE_MS);
  expect(await jobsOf("sentinel.showYoung")).toHaveLength(2);

  // Leaving and joining again doesn't get anyone around it, and staff aren't told again.
  await gate.joined(joins("new", 0, new Date(Date.now() + 1_000)));
  expect(guard.giveRole).toHaveBeenCalledTimes(2);
  expect(await jobsOf("sentinel.showYoung")).toHaveLength(2);

  await expect(gate.letIn(member, "new")).rejects.toThrow("moderate members");
  await gate.letIn(mod, "new");
  expect(guard.takeRole).toHaveBeenCalledWith(serverId, "new", "9", "Let in by staff");
});

test("young accounts can be kicked instead, and staff hear when that fails", async () => {
  await ruleBook.configure(owner, "gate", { days: "7", kick: "yes" });
  await gate.joined(joins("ada", 1));
  const [found] = await sentinel.book.ofMember(serverId, "ada");
  expect(found).toMatchObject({ kind: "kick", rule: "gate", source: "rule", status: "done" });
  await gate.joined(joins("gone", 1));
  expect((await told()).at(-1)).toContain("They aren't in this server.");
  await ruleBook.setMode(owner, "gate", "off");
});

test("while the rule only watches, a raid is written down and nothing else happens", async () => {
  await ruleBook.configure(owner, "raid", { joins: "5", seconds: "60", hours: "2", roleId: null });
  await ruleBook.setMode(owner, "raid", "watch");
  await crowd("calm", 4);
  for (let time = 0; time < 6; time += 1) await gate.joined(joins("calm 0", 400));
  expect(await latestRaid()).toBeUndefined();
  await crowd("watched", 8);
  const raid = await latestRaid();
  expect(raid?.status).toBe("open");
  expect(raid?.joins).toHaveLength(12);
  if (raid) await raids.start(raid.id);
  expect(guard.pauseInvites).not.toHaveBeenCalled();
  expect(guard.giveRole).not.toHaveBeenCalled();
  expect(await jobsOf("sentinel.startRaid")).toHaveLength(0);
  const started = await client.orm.platform.Job.where({ kind: "sentinel.startRaid" }).all();
  expect(
    started.filter(({ payload }) => JSON.stringify(payload).includes(raid?.id ?? "?")),
  ).toHaveLength(1);
});

test("a raid ends when it has been calm for a while", async () => {
  const raid = await latestRaid();
  if (!raid) throw new Error("There should be a raid");
  expect(await raids.follow(raid.id)).toBe(true);
  const earlier = new Date(Date.now() - 11 * MINUTE_MS);
  await client.orm.sentinel.RaidJoin.where({ raidId: raid.id }).updateAll({ joinedAt: earlier });
  expect(await raids.follow(raid.id)).toBe(false);
  expect(await latestRaid()).toMatchObject({ status: "over", endedAt: earlier });
});

test("an enforced raid pauses the invites, and everyone who joins has to wait", async () => {
  await ruleBook.setMode(owner, "raid", "enforce");
  await crowd("too few", 4);
  expect((await latestRaid())?.status).toBe("over");
  await crowd("raider", 6);
  const raid = await latestRaid();
  if (!raid) throw new Error("There should be a raid");
  expect(raid.joins).toHaveLength(10);
  expect(new Set(held())).toEqual(new Set(raid.joins.map(({ memberId }) => memberId)));
  await raids.start(raid.id);
  const [, until] = guard.pauseInvites.mock.calls[0] ?? [];
  expect(until?.getTime()).toBeCloseTo(Date.now() + 2 * 60 * MINUTE_MS, -5);
  expect((await latestRaid())?.pausedUntil).toEqual(until);

  await expect(raids.open(member, raid.id)).rejects.toThrow("moderate members");
  await raids.open(mod, raid.id);
  expect(guard.pauseInvites).toHaveBeenLastCalledWith(serverId, null);
});

test("a false alarm lets everyone in, and doesn't start again right away", async () => {
  const raid = await latestRaid();
  if (!raid) throw new Error("There should be a raid");
  await raids.pause(mod, raid.id);
  await raids.dismiss(mod, raid.id);
  expect(guard.pauseInvites).toHaveBeenLastCalledWith(serverId, null);
  const released = (await jobsOf("sentinel.release")).map(
    ({ payload }) => (payload as { memberId: string }).memberId,
  );
  for (const { memberId } of raid.joins) expect(released).toContain(memberId);
  await expect(raids.clear(mod, raid.id)).rejects.toThrow("already decided");

  await crowd("fan", 10);
  expect((await latestRaid())?.id).toBe(raid.id);
});

test("kicking everyone needs its own permission, and gives each of them a job", async () => {
  await client.orm.sentinel.Raid.where({ serverId }).deleteAll();
  await crowd("bot", 7);
  const raid = await latestRaid();
  if (!raid) throw new Error("There should be a raid");
  const subject = { subjectType: "member", subjectId: "mod" } as const;
  await sentinel.editor.setOverride(owner, subject, "members.remove", false);
  await expect(raids.clear(mod, raid.id)).rejects.toThrow("kick and ban");
  await sentinel.editor.setOverride(owner, subject, "members.remove", null);
  await raids.clear(mod, raid.id);
  const kicks = await jobsOf("sentinel.kickRaider");
  expect(kicks).toHaveLength(raid.joins.length);
  expect(kicks[0]?.payload).toMatchObject({ actor: { userId: "mod", roleIds: ["mods"] } });
  expect(await latestRaid()).toMatchObject({ status: "cleared", decidedById: "mod" });
});

test("staff hear about it when the invites can't be paused", async () => {
  await client.orm.sentinel.Raid.where({ serverId }).deleteAll();
  await crowd("late", 6);
  const raid = await latestRaid();
  if (!raid) throw new Error("There should be a raid");
  guard.pauseInvites.mockRejectedValueOnce(new Refusal("I need Manage Server."));
  await raids.start(raid.id);
  expect((await told()).at(-1)).toBe("I can't pause the invites. I need Manage Server.");
  expect((await latestRaid())?.pausedUntil).toBeNull();
});
