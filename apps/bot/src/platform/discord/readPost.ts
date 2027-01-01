import type { Message } from "discord.js";
import type { Actor } from "../access/actor.ts";
import { actorOf } from "./actorOf.ts";

/** A message that someone just wrote or changed. */
export interface Post {
  readonly author: Actor;
  readonly channelId: string;
  readonly messageId: string;
  /** Where it is: the channel, and for a thread also the channel that it belongs to. */
  readonly within: readonly string[];
  /** In milliseconds. */
  readonly at: number;
  readonly text: string;
  /** The name and size of each one. */
  readonly files: readonly string[];
  readonly link: string;
}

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
