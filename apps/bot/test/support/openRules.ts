import { vi } from "vitest";
import { createGate } from "../../src/modules/sentinel/services/createGate.ts";
import { createProtection } from "../../src/modules/sentinel/services/createProtection.ts";
import { createRaids, type Newcomer } from "../../src/modules/sentinel/services/createRaids.ts";
import { createRuleActions } from "../../src/modules/sentinel/services/createRuleActions.ts";
import { createRuleBook } from "../../src/modules/sentinel/services/createRuleBook.ts";
import type { Guard } from "../../src/modules/sentinel/services/guard.ts";
import type { Post } from "../../src/platform/discord/readPost.ts";
import { openSentinel } from "./openSentinel.ts";

const DAY_MS = 24 * 60 * 60_000;

/** Sentinel with its automatic rules, and a stand-in for what they do in Discord. */
export async function openRules(name: string) {
  const sentinel = await openSentinel(name);
  const { client, queue, access, audit, moderation, settings, dependencies, serverId, actor } =
    sentinel;
  const guard = {
    self: () => actor("bot"),
    remove: vi.fn<Guard["remove"]>(() => Promise.resolve()),
    giveRole: vi.fn<Guard["giveRole"]>(() => Promise.resolve()),
    takeRole: vi.fn<Guard["takeRole"]>(() => Promise.resolve()),
    pauseInvites: vi.fn<Guard["pauseInvites"]>(() => Promise.resolve()),
    leadsElsewhere: vi.fn<Guard["leadsElsewhere"]>((_, code) => Promise.resolve(code !== "ours")),
    applyFilter: vi.fn<Guard["applyFilter"]>((_, { kind, mode }) =>
      Promise.resolve(mode === "off" ? null : `${serverId} ${kind}`),
    ),
  } satisfies Guard;

  const ruleBook = createRuleBook(dependencies, guard, settings);
  const actions = createRuleActions(client, queue, guard, moderation);
  const shared = { client, queue, access, audit, guard, ruleBook, actions };
  const raids = createRaids(shared);
  await settings.setChannel(sentinel.owner, "cases");

  let messages = 0;
  /** A message that someone writes, one second after the one before it. */
  const post = (userId: string, text: string, more: Partial<Post> = {}): Post => {
    messages += 1;
    const channelId = more.channelId ?? "general";
    return {
      ...{ author: actor(userId), channelId, messageId: String(messages), files: [], text },
      ...{ at: messages * 1_000, within: [channelId], link: `https://discord.com/${messages}` },
      ...more,
    };
  };

  const joins = (userId: string, accountDays: number, joinedAt = new Date()): Newcomer => {
    const accountSince = new Date(joinedAt.getTime() - accountDays * DAY_MS);
    return { serverId, userId, accountSince, joinedAt };
  };

  /** What staff were told, oldest first. */
  async function told(): Promise<string[]> {
    const jobs = await client.orm.platform.Job.where({ kind: "sentinel.tellStaff" })
      .orderBy((job) => job.id.asc())
      .all();
    const payloads = jobs.map(({ payload }) => payload as { serverId: string; words: string });
    return payloads.filter((payload) => payload.serverId === serverId).map(({ words }) => words);
  }

  /** The payloads of all jobs of a kind that belong to this server. */
  async function jobsOf(kind: string) {
    const jobs = await client.orm.platform.Job.where({ kind }).all();
    return jobs.filter(({ payload }) => JSON.stringify(payload).includes(serverId));
  }

  return {
    ...sentinel,
    ...{ guard, ruleBook, actions, raids, post, joins, told, jobsOf },
    protection: createProtection(access, guard, ruleBook, actions),
    gate: createGate({ ...shared, raids }),
  };
}
