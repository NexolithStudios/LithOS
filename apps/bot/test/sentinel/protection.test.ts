import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { Refusal } from "../../src/platform/access/refusal.ts";
import { openRules } from "../support/openRules.ts";

const sentinel = await openRules("protection");
const { ruleBook, protection, guard, enforcer, book, post, told, owner, serverId } = sentinel;
afterAll(sentinel.close);
beforeEach(() => {
  vi.clearAllMocks();
});

const casesOf = (memberId: string) => book.ofMember(serverId, memberId);
const removed = () => guard.remove.mock.calls.flatMap(([messages]) => messages);

/** The same message in several channels, all at once, the way a spam bot does it. */
async function spam(userId: string, channels: number) {
  const posts = Array.from({ length: channels }, (_, index) =>
    post(userId, "Free nitro for everyone", { channelId: `channel ${index}`, at: 5_000_000 }),
  );
  await Promise.all(posts.map((message) => protection.written(message)));
  return posts;
}

test("a rule that only watches writes down what it would have done, and does nothing", async () => {
  await ruleBook.setMode(owner, "spam", "watch");
  await ruleBook.setMode(owner, "links", "watch");
  await spam("bob", 10);
  await protection.written(post("ada", "come to discord.gg/other"));

  expect(guard.remove).not.toHaveBeenCalled();
  expect([...(await casesOf("ada")), ...(await casesOf("bob"))]).toEqual([]);
  const words = await told();
  expect(words).toHaveLength(2);
  expect(words[0]).toContain("**Spam** by <@bob>: the same message 4 times within a minute, in 4");
  expect(words[0]).toContain("I delete the messages, and they get a timeout for 1 hour");
  expect(words[1]).toContain("**Links** by <@ada>: an invite to another server");
});

test("switching to enforce counts at once, also for someone who was just found", async () => {
  await ruleBook.setMode(owner, "links", "enforce");
  const link = post("ada", "look at https://dlscord.com/gift");
  await protection.written(link);
  expect(removed()).toEqual([link]);
  expect(await casesOf("ada")).toMatchObject([
    {
      ...{ kind: "warning", rule: "links", source: "rule", points: 1, moderatorId: "bot" },
      reason: "Links: a link to dlscord.com, which only looks like discord.com",
      evidence: { text: "look at https://dlscord.com/gift", link: link.link },
    },
  ]);
});

test("an enforced rule deletes everything and makes one case of it", async () => {
  await ruleBook.setMode(owner, "spam", "enforce");
  const posts = await spam("bob", 10);
  expect(new Set(removed().map(({ messageId }) => messageId))).toEqual(
    new Set(posts.map(({ messageId }) => messageId)),
  );
  const [found, ...others] = await casesOf("bob");
  expect(others).toEqual([]);
  expect(found).toMatchObject({ kind: "timeout", rule: "spam", points: 3, status: "active" });
  expect(enforcer.carryOut).toHaveBeenCalledTimes(1);
  expect(enforcer.tell).toHaveBeenCalledTimes(1);
});

test("staff can write what they want, and so can everyone in some channels", async () => {
  await ruleBook.setSkippedChannels(owner, ["ads"]);
  const text = "https://dlscord.com/gift";
  await protection.written(post("mod", text, { author: sentinel.mod }));
  await protection.written(post("carl", text, { channelId: "ads" }));
  await protection.written(post("carl", text, { channelId: "thread", within: ["thread", "ads"] }));
  expect(guard.remove).not.toHaveBeenCalled();

  await sentinel.editor.setOverride(
    owner,
    { subjectType: "member", subjectId: "carl" },
    "rules.skip",
    true,
  );
  await protection.written(post("carl", text));
  expect(guard.remove).not.toHaveBeenCalled();
});

test("a link that is put in later counts too, an invite to this server doesn't", async () => {
  await protection.written(post("dora", "discord.gg/ours"));
  expect(guard.remove).not.toHaveBeenCalled();
  await protection.edited(post("dora", "discord.gg/ours https://disc0rd.com"));
  expect(guard.remove).toHaveBeenCalledTimes(1);
});

test("points from rules lead to steps, but never to a shorter timeout", async () => {
  const bot = sentinel.actor("bot");
  const byRule = (rule: "words" | "flagged", points: number, minutes: number) =>
    sentinel.moderation.punishByRule(bot, rule, {
      ...{ kind: "timeout", memberId: "ada", reason: "Test", points, minutes },
    });
  const step = { days: 30, kind: "timeout", minutes: 60 } as const;
  await sentinel.settings.addStep(owner, { ...step, points: 4 });
  await sentinel.settings.addStep(owner, { ...step, points: 9 });

  // Ada has 1 point from before, so this makes 4.
  expect((await byRule("words", 3, 10)).next).toMatchObject({
    ...{ kind: "timeout", source: "escalation", rule: null, status: "active" },
    reason: expect.stringContaining("4 points in 30 days") as string,
  });
  const { done, next } = await byRule("flagged", 5, 1_440);
  expect(next).toBeUndefined();
  expect((await casesOf("ada")).find(({ status }) => status === "active")?.id).toBe(done.id);
});

test("staff hear about it when something didn't work", async () => {
  guard.remove.mockRejectedValueOnce(new Refusal("I need Manage Messages."));
  enforcer.carryOut.mockRejectedValueOnce(new Refusal("I need Timeout Members."));
  await protection.written(post("admin", "https://dlscord.com"));
  const last = (await told()).at(-1);
  expect(last).toContain("**Links** by <@admin>");
  expect(last).toContain("I need Manage Messages.");
  expect(last).toContain("I need Timeout Members.");
});

test("what Discord blocked only leads to a case when the rule says so", async () => {
  const blocked = {
    ...{ serverId, memberId: "mallory", discordRuleId: `${serverId} mentions` },
    ...{ text: "@a @b @c", link: "https://discord.com/x" },
  };
  await protection.blocked(blocked);
  await ruleBook.setMode(owner, "mentions", "enforce");
  await ruleBook.configure(owner, "mentions", { limit: "3", points: "0", minutes: "0" });
  await protection.blocked(blocked);
  expect(await casesOf("mallory")).toEqual([]);

  await ruleBook.configure(owner, "mentions", { limit: "3", points: "2", minutes: "10" });
  enforcer.examine.mockResolvedValueOnce({
    ...{ actor: { userId: "bot", rank: 9 }, bot: { userId: "bot", rank: 9, can: ["timeout"] } },
    member: { userId: "mallory", rank: 1, isAdministrator: false },
  });
  await Promise.all([protection.blocked(blocked), protection.blocked(blocked)]);
  expect(await casesOf("mallory")).toMatchObject([
    {
      kind: "timeout",
      rule: "mentions",
      reason: "Mass mentions: too many mentions in one message",
    },
  ]);
  await protection.blocked({ ...blocked, discordRuleId: "made by a person" });
  expect(await casesOf("mallory")).toHaveLength(1);
});

test("two bots that see the same message make one case", async () => {
  const bot = sentinel.actor("bot");
  const wanted = { kind: "warning", minutes: null, memberId: "bob", reason: "Links" } as const;
  const both = await Promise.allSettled([
    sentinel.moderation.punishByRule(bot, "suspected", wanted),
    sentinel.moderation.punishByRule(bot, "suspected", wanted),
  ]);
  expect(both.map(({ status }) => status).toSorted()).toEqual(["fulfilled", "rejected"]);
});
