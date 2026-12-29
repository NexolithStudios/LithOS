import {
  AutoModerationActionType,
  Events,
  channelLink,
  type Client,
  type GuildMember,
  type Message,
} from "discord.js";
import { actorOf } from "../../../platform/discord/actorOf.ts";
import { switchesOff } from "../../../platform/discord/createDiscordClient.ts";
import type { Logger } from "../../../platform/logging/createLogger.ts";
import type { Gate } from "../services/createGate.ts";
import type { Post, Protection } from "../services/createProtection.ts";
import type { Newcomer } from "../services/createRaids.ts";
import type { RuleBook } from "../services/createRuleBook.ts";

/** Restarts and crashes are over sooner than this. */
const LATELY_MS = 15 * 60_000;

/** Nothing for what bots, webhooks and Discord itself write. */
export function readPost(message: Message): Post | undefined {
  const { member, channel, author, webhookId, attachments, messageSnapshots } = message;
  if (!message.inGuild() || !member || author.bot || webhookId || message.system) return undefined;
  const parentId = channel.isThread() ? channel.parentId : null;
  // A forwarded message has no text of its own.
  const texts = [message.content, ...messageSnapshots.map(({ content }) => content)];
  return {
    author: actorOf(member),
    channelId: message.channelId,
    messageId: message.id,
    at: message.createdTimestamp,
    within: [message.channelId, ...(parentId ? [parentId] : [])],
    text: texts.filter((text) => text !== "").join("\n"),
    files: attachments.map(({ name, size }) => `${name} ${size}`),
    link: message.url,
  };
}

function readNewcomer({ guild, user, joinedAt }: GuildMember): Newcomer {
  return {
    serverId: guild.id,
    userId: user.id,
    accountSince: user.createdAt,
    joinedAt: joinedAt ?? new Date(),
  };
}

interface Watchers {
  readonly protection: Protection;
  readonly gate: Gate;
  readonly ruleBook: RuleBook;
}

/** Passes on what members do, for the automatic rules. */
export function watchMembers(discord: Client, watchers: Watchers, logger: Logger) {
  const { protection, gate, ruleBook } = watchers;
  const watch = (work: Promise<void>, what: string) => {
    work.catch((error: unknown) => {
      logger.error({ err: error }, `could not check ${what}`);
    });
  };

  discord.on(Events.MessageCreate, (message) => {
    const post = readPost(message);
    if (post) watch(protection.written(post), "a message");
  });
  discord.on(Events.MessageUpdate, (before, message) => {
    // Discord also reports a change when it only adds the preview of a link.
    const post = before.content === message.content ? undefined : readPost(message);
    if (post) watch(protection.edited(post), "a changed message");
  });
  discord.on(Events.GuildMemberAdd, (member) => {
    if (!member.user.bot) watch(gate.joined(readNewcomer(member)), "someone who joined");
  });
  discord.on(Events.AutoModerationActionExecution, (event) => {
    if (event.action.type !== AutoModerationActionType.BlockMessage) return;
    const { guild, userId: memberId, ruleId: discordRuleId, content: text, channelId } = event;
    const link = channelLink(channelId ?? guild.id, guild.id);
    const blocked = { serverId: guild.id, memberId, discordRuleId, text, link };
    watch(protection.blocked(blocked), "a blocked message");
  });

  return {
    /** Looks at those who joined a moment ago, because the bot may have been off. */
    async catchUp(): Promise<void> {
      if (switchesOff(discord).includes("Server Members Intent")) return;
      for (const guild of discord.guilds.cache.values()) {
        try {
          const { rules } = await ruleBook.current(guild.id);
          if (rules.gate.mode === "off") continue;
          for (const member of (await guild.members.fetch()).values()) {
            const { user, joinedTimestamp } = member;
            if (user.bot || (joinedTimestamp ?? 0) < Date.now() - LATELY_MS) continue;
            await gate.checkAge(readNewcomer(member));
          }
        } catch (error) {
          logger.warn({ err: error, server: guild.id }, "can't look at who joined lately");
        }
      }
    },
  };
}
