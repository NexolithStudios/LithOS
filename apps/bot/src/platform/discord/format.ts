import { TimestampStyles, escapeMarkdown, time } from "discord.js";

/** Midday in UTC falls on the same calendar day nearly everywhere. */
export const day = (value: string) =>
  time(new Date(`${value}T12:00:00Z`), TimestampStyles.LongDate);

export const ago = (date: Date) => time(date, TimestampStyles.RelativeTime);

export const people = (userIds: readonly string[]) =>
  userIds.map((userId) => `<@${userId}>`).join(", ");

/** Shows what people wrote as it is, so a link in it can't hide where it goes. */
export const plain = (words: string) =>
  escapeMarkdown(words).replace(/[[\]]/g, (bracket) => `\\${bracket}`);

/** Spaces and round brackets inside the address would end the link too early. */
export const link = (label: string, address: string) =>
  `[${label}](${address.replace(/[\s()]/g, (character) => `%${character.charCodeAt(0).toString(16)}`)})`;

/** One line of facts. Leaves out whatever has no value. */
export function facts(values: Readonly<Record<string, string | null | undefined>>): string {
  return Object.entries(values)
    .flatMap(([label, value]) => (value ? [`**${label}:** ${value}`] : []))
    .join(" · ");
}

/** Joins parts with line breaks. Leaves out whatever is empty. */
export const lines = (...parts: (string | null | undefined | false)[]) =>
  parts.filter((part) => part).join("\n");

export function progressBar(done: number, total: number): string {
  const filled = total === 0 ? 0 : Math.round((done / total) * 10);
  return "▰".repeat(filled) + "▱".repeat(10 - filled);
}
