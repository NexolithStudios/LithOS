import type { Access } from "../../../platform/access/createAccess.ts";
import type { Actor } from "../../../platform/access/actor.ts";
import { invitesIn, linkProblem } from "../domain/links.ts";
import { describeRule, isFilter, rules, sanctionOf, type FilterKind } from "../domain/rules.ts";
import { createSpamDetector, type Content, type Sighting } from "../domain/spam.ts";
import type { RuleActions } from "./createRuleActions.ts";
import type { RuleBook, Setup } from "./createRuleBook.ts";
import type { Guard, MessagePlace } from "./guard.ts";

const EPISODE_MS = 60_000;
/** Asking Discord about every single one would take too long. */
const MAX_INVITES = 5;

/** A message that someone just wrote or changed. */
export interface Post extends Sighting, Content {
  readonly author: Actor;
  /** Where it is: the channel, and for a thread also the channel that it belongs to. */
  readonly within: readonly string[];
  readonly link: string;
}

/** Something that Discord's AutoMod blocked. */
export interface Blocked {
  readonly serverId: string;
  readonly memberId: string;
  readonly discordRuleId: string;
  readonly text: string;
  readonly link: string;
}

interface Finding {
  readonly kind: "spam" | "links";
  readonly post: Post;
  /** Completes "Spam: ...". The member can read it. */
  readonly reason: string;
  readonly messages: readonly MessagePlace[];
}

const blockedFor: Readonly<Record<FilterKind, string>> = {
  words: "a word that is blocked here",
  flagged: "a word that hurts people",
  mentions: "too many mentions in one message",
  suspected: "a message that Discord takes for spam",
};

export type Protection = ReturnType<typeof createProtection>;

/** Looks at everything that members write. */
export function createProtection(
  access: Access,
  guard: Guard,
  ruleBook: RuleBook,
  actions: RuleActions,
) {
  const lookForSpam = createSpamDetector();
  /**
   * One case is enough for everything that someone does within a minute. This remembers who that
   * is about. It says whether more of their messages have to go, and is forgotten if they don't.
   */
  const episodes = new Map<string, Promise<boolean>>();

  async function begin(key: string, episode: Promise<boolean>): Promise<boolean> {
    episodes.set(key, episode);
    let goesOn = false;
    try {
      goesOn = await episode;
    } finally {
      if (goesOn) setTimeout(() => episodes.delete(key), EPISODE_MS).unref();
      else episodes.delete(key);
    }
    return goesOn;
  }

  /** Says whether the messages are gone, and more of them have to go. */
  async function act({ kind, post, reason, messages }: Finding): Promise<boolean> {
    const { author, text, link } = post;
    const { serverId, userId: memberId } = author;
    if (await access.can(author, "rules.skip")) return false;
    const { mode, settings } = (await ruleBook.current(serverId)).rules[kind];
    const { name } = rules[kind];
    const found = `**${name}** by <@${memberId}>: ${reason}.`;
    if (mode !== "enforce") {
      const { does } = describeRule(kind, settings);
      const words = `${found} [Look at it](${link})\n-# I only watch for now. With “Enforce”: ${does}.`;
      await actions.tell(serverId, `${kind}:${memberId}`, words);
      return false;
    }

    const sanction = sanctionOf(settings);
    const { points } = settings;
    const about = { memberId, reason: `${name}: ${reason}`, points, evidence: { text, link } };
    const problems = await Promise.all([
      actions.attempt(guard.remove(messages)),
      sanction ? actions.punish(serverId, kind, { ...sanction, ...about }) : [],
    ]);
    if (problems.flat().length > 0) {
      const words = `${found} I couldn't do everything about it. ${problems.flat().join(" ")}`;
      await actions.tell(serverId, `${kind}:${memberId}:problem`, words);
    }
    return true;
  }

  const keyOf = (kind: string, { serverId, userId }: Pick<Actor, "serverId" | "userId">) =>
    `${kind}:${serverId}:${userId}`;

  async function handle(finding: Finding): Promise<boolean> {
    const { kind, post, messages } = finding;
    const key = keyOf(kind, post.author);
    const episode = episodes.get(key);
    if (!episode) return begin(key, act(finding));
    if (!(await episode.catch(() => false))) return false;
    await actions.attempt(guard.remove(messages));
    return true;
  }

  /** Says whether the message is gone. */
  async function checkSpam(post: Post, { rules: { spam } }: Setup): Promise<boolean> {
    if (spam.mode === "off") return false;
    const { author, channelId, messageId, at } = post;
    const place = { channelId, messageId, at };
    const key = keyOf("spam", author);
    const run = episodes.has(key)
      ? { reason: "", messages: [place] }
      : lookForSpam(key, place, post, spam.settings);
    return run ? handle({ kind: "spam", post, ...run }) : false;
  }

  async function findLink(
    { text, author }: Post,
    { rules: { links }, sites }: Setup,
  ): Promise<string | undefined> {
    const { invites, disguised } = links.settings;
    const problem = linkProblem(text, sites, disguised);
    if (problem || !invites) return problem;
    const codes = invitesIn(text, sites);
    if (codes.length > MAX_INVITES) return "too many invites in one message";
    for (const code of codes) {
      if (await guard.leadsElsewhere(author.serverId, code)) return "an invite to another server";
    }
    return undefined;
  }

  async function checkLinks(post: Post, setup: Setup): Promise<void> {
    if (setup.rules.links.mode === "off") return;
    const reason = await findLink(post, setup);
    if (reason) await handle({ kind: "links", post, reason, messages: [post] });
  }

  const skips = (post: Post, { skippedChannelIds }: Setup) =>
    post.within.some((channelId) => skippedChannelIds.includes(channelId));

  return {
    async written(post: Post): Promise<void> {
      const setup = await ruleBook.current(post.author.serverId);
      if (skips(post, setup)) return;
      if (!(await checkSpam(post, setup))) await checkLinks(post, setup);
    },

    /** People also put a link into a message later on. */
    async edited(post: Post): Promise<void> {
      const setup = await ruleBook.current(post.author.serverId);
      if (!skips(post, setup)) await checkLinks(post, setup);
    },

    /** Discord already stopped the message, so this is only about points and timeouts. */
    async blocked({ serverId, memberId, discordRuleId, text, link }: Blocked): Promise<void> {
      const kind = await ruleBook.kindOf(discordRuleId);
      if (!kind || !isFilter(kind)) return;
      const { mode, settings } = (await ruleBook.current(serverId)).rules[kind];
      const sanction = sanctionOf(settings);
      const key = keyOf(kind, { serverId, userId: memberId });
      if (mode !== "enforce" || !sanction || episodes.has(key)) return;
      void begin(key, Promise.resolve(true));
      const { name } = rules[kind];
      const reason = `${name}: ${blockedFor[kind]}`;
      const about = { memberId, reason, points: settings.points, evidence: { text, link } };
      const problems = await actions.punish(serverId, kind, { ...sanction, ...about });
      if (problems.length === 0) return;
      const words = `**${name}** by <@${memberId}>: ${blockedFor[kind]}. Discord blocked the message, but I couldn't do the rest. ${problems.join(" ")}`;
      await actions.tell(serverId, `${kind}:${memberId}:problem`, words);
    },
  };
}
