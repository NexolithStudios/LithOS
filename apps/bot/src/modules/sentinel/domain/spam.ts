const MINUTE_MS = 60_000;
/** Short answers such as "yes" come again and again without being spam. */
const SHORTEST_COPY = 10;

/** Where a message is, and when it was sent, in milliseconds. */
export interface Sighting {
  readonly channelId: string;
  readonly messageId: string;
  readonly at: number;
}

export interface Content {
  readonly text: string;
  /** Names and sizes of the files, because every copy of a file has another address. */
  readonly files: readonly string[];
}

export interface SpamLimits {
  readonly messages: number;
  readonly seconds: number;
  readonly copies: number;
}

export interface Run {
  readonly reason: string;
  readonly messages: readonly Sighting[];
}

/** What copies of a message have in common. Nothing when it is too short to tell. */
function fingerprint({ text, files }: Content): string | null {
  const words = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (files.length === 0 && words.length < SHORTEST_COPY) return null;
  return [words, ...files].join("\n");
}

/** Remembers for a minute what everyone wrote. Kept in memory, so a restart forgets it. */
export function createSpamDetector() {
  const seen = new Map<string, (Sighting & { readonly print: string | null })[]>();

  /** Adds a message. When it completes a run of spam, counting starts again after it. */
  return function look(
    author: string,
    sighting: Sighting,
    content: Content,
    limits: SpamLimits,
  ): Run | undefined {
    const { at: now } = sighting;
    for (const [known, sightings] of seen) {
      if ((sightings.at(-1)?.at ?? 0) <= now - MINUTE_MS) seen.delete(known);
    }
    const latest = { ...sighting, print: fingerprint(content) };
    const recent = [...(seen.get(author) ?? []), latest].filter(({ at }) => at > now - MINUTE_MS);
    seen.set(author, recent);

    const copies = recent.filter(({ print }) => print !== null && print === latest.print);
    if (copies.length >= limits.copies) {
      seen.delete(author);
      const channels = new Set(copies.map(({ channelId }) => channelId)).size;
      const where = channels > 1 ? `, in ${channels} channels` : "";
      const reason = `the same message ${copies.length} times within a minute${where}`;
      return { reason, messages: copies };
    }
    const burst = recent.filter(({ at }) => at > now - limits.seconds * 1_000);
    if (burst.length >= limits.messages) {
      seen.delete(author);
      const reason = `${burst.length} messages within ${limits.seconds} seconds`;
      return { reason, messages: burst };
    }
    return undefined;
  };
}
