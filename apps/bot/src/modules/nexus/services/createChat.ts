import type { Post } from "../../../platform/discord/readPost.ts";
import type { Ledger } from "./createLedger.ts";
import type { RuleBook } from "./createXpRules.ts";

/** Only one message a minute counts. */
const PAUSE_MS = 60_000;
const REMEMBERED = 5;

export type Chat = ReturnType<typeof createChat>;

/** Case, spaces and punctuation don't make it a new message. The beginning is enough to compare. */
const simplify = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .slice(0, 100);

/**
 * Decides which messages bring XP. What people wrote lately is only kept in memory, for a day at most.
 * The database makes sure that a day never brings more than it can, also after a restart.
 */
export function createChat(rules: RuleBook, ledger: Ledger) {
  let today = "";
  const latest = new Map<string, { readonly at: number; readonly texts: readonly string[] }>();

  return {
    async wrote({ author, within, text, files, at }: Post): Promise<void> {
      const { serverId, userId } = author;
      const day = new Date(at).toISOString().slice(0, 10);
      if (day !== today) latest.clear();
      today = day;

      const key = `${serverId}:${userId}`;
      const before = latest.get(key);
      const words = simplify([text, ...files].join(" "));
      if (before && (at - before.at < PAUSE_MS || before.texts.includes(words))) return;
      const texts = [words, ...(before?.texts ?? [])].slice(0, REMEMBERED);
      latest.set(key, { at, texts });

      const { chat, quietChannelIds } = await rules.load(serverId);
      if (chat === 0 || within.some((id) => quietChannelIds.includes(id))) return;
      await ledger.addMessage(serverId, userId, day);
    },
  };
}
