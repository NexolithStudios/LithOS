import { Events, type Client } from "discord.js";
import { isDatabaseUnavailable } from "../../../platform/database/isDatabaseUnavailable.ts";
import { readPost } from "../../../platform/discord/readPost.ts";
import type { Logger } from "../../../platform/logging/createLogger.ts";
import type { Chat } from "../services/createChat.ts";

/** Passes on what members write, for the XP that messages bring. */
export function watchChat(discord: Client, chat: Chat, logger: Logger): void {
  discord.on(Events.MessageCreate, (message) => {
    const post = readPost(message);
    if (!post) return;
    chat.wrote(post).catch((error: unknown) => {
      // Without the database, this would be in the log for every message.
      if (!isDatabaseUnavailable(error)) logger.error({ err: error }, "could not count a message");
    });
  });
}
