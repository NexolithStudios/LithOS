import {
  AuditLogEvent,
  Events,
  type Client,
  type Guild,
  type GuildAuditLogsEntry,
} from "discord.js";
import type { Logger } from "../../../platform/logging/createLogger.ts";
import type { HandAction, HandRecords } from "../services/createHandRecords.ts";
import type { SentinelSettings } from "../services/createSentinelSettings.ts";

/** The kinds of entries that can be about a ban, a kick or a timeout. */
const WATCHED = [
  AuditLogEvent.MemberBanAdd,
  AuditLogEvent.MemberBanRemove,
  AuditLogEvent.MemberKick,
  AuditLogEvent.MemberUpdate,
] as const;

/** Reads what someone did by hand. Nothing when the entry is about something else. */
export function readEntry(entry: GuildAuditLogsEntry, serverId: string): HandAction | undefined {
  const { id: entryId, action, targetId, executorId, reason, createdAt, changes } = entry;
  if (!targetId || !executorId) return undefined;
  const about = { entryId, serverId, memberId: targetId, moderatorId: executorId, createdAt };
  const base = { ...about, reason: reason?.trim() ? reason : null, lifted: false, expiresAt: null };
  switch (action) {
    case AuditLogEvent.MemberBanAdd:
      return { ...base, kind: "ban" };
    case AuditLogEvent.MemberBanRemove:
      return { ...base, kind: "ban", lifted: true };
    case AuditLogEvent.MemberKick:
      return { ...base, kind: "kick" };
    case AuditLogEvent.MemberUpdate: {
      const change = changes.find(({ key }) => key === "communication_disabled_until");
      if (!change) return undefined;
      const until = typeof change.new === "string" ? new Date(change.new) : null;
      return { ...base, kind: "timeout", lifted: !until, expiresAt: until };
    }
    default:
      return undefined;
  }
}

/** Gives a case to everything that staff do without the bot, also while it was off. */
export function watchAuditLog(
  discord: Client,
  records: HandRecords,
  settings: SentinelSettings,
  logger: Logger,
) {
  async function save(entry: GuildAuditLogsEntry, guild: Guild): Promise<void> {
    // What the bot does itself already has a case.
    if (entry.executorId === discord.user?.id) return;
    const action = readEntry(entry, guild.id);
    if (action) await records.save(action);
  }

  discord.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
    save(entry, guild).catch((error: unknown) => {
      logger.error({ err: error, entry: entry.id }, "could not save what was done by hand");
    });
  });

  return {
    /** Looks at what happened while nobody was listening. */
    async catchUp(): Promise<void> {
      for (const guild of discord.guilds.cache.values()) {
        try {
          const from = await settings.since(guild.id);
          const logs = await Promise.all(
            WATCHED.map((type) => guild.fetchAuditLogs({ type, limit: 100 })),
          );
          const missed = logs
            .flatMap(({ entries }) => [...entries.values()])
            .filter(({ createdAt }) => createdAt > from)
            .toSorted((a, b) => a.createdTimestamp - b.createdTimestamp);
          for (const entry of missed) await save(entry, guild);
        } catch (error) {
          logger.warn({ err: error, server: guild.id }, "can't read the server's audit log");
        }
      }
    },
  };
}
