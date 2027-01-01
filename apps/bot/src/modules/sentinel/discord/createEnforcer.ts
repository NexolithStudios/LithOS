import { PermissionFlagsBits, RESTJSONErrorCodes, type Client } from "discord.js";
import { Refusal } from "../../../platform/access/refusal.ts";
import type { Publisher } from "../../../platform/discord/createPublisher.ts";
import { shorten } from "../../../platform/discord/panel.ts";
import type { CaseKind } from "../domain/cases.ts";
import type { Enforcer } from "../services/enforcer.ts";
import { guildOf, ifExists, withPermission } from "../../../platform/discord/askDiscord.ts";
import { noticePanel } from "./memberPanels.ts";

/** Discord's audit log has room for this much. */
const MAX_AUDIT_REASON = 512;
/** Discord hands out the latest messages of a channel in pages of this size. */
const PAGE = 100;
/** Older messages can only be deleted one by one. */
const BULK_LIMIT_MS = 14 * 24 * 60 * 60_000;

/** What the bot's role needs for each kind of case, apart from sending messages. */
const NEEDS: Readonly<Record<CaseKind, bigint>> = {
  warning: 0n,
  timeout: PermissionFlagsBits.ModerateMembers,
  kick: PermissionFlagsBits.KickMembers,
  ban: PermissionFlagsBits.BanMembers,
};

const noticeKey = (caseId: string) => `notice:${caseId}`;

/** Does in Discord what the services decide. */
export function createEnforcer(discord: Client, publisher: Publisher): Enforcer {
  /** The bot does it, so Discord's audit log has to say who asked for it. */
  function auditReason(number: number, askedBy: string | null, reason: string): string {
    const name = discord.users.cache.get(askedBy ?? "")?.username;
    return shorten(`Case ${number}${name ? `, by ${name}` : ""}: ${reason}`, MAX_AUDIT_REASON);
  }

  return {
    nameOf: async (userId) => (await discord.users.fetch(userId)).username,

    async examine(actor, memberId) {
      const guild = guildOf(discord, actor.serverId);
      const rankOf = (userId: string, roleIds: Iterable<string>) =>
        userId === guild.ownerId
          ? Infinity
          : Math.max(0, ...[...roleIds].map((id) => guild.roles.cache.get(id)?.position ?? 0));
      const me = await guild.members.fetchMe();
      // Discord only says when someone's roles change if a switch is on, so the bot always asks.
      const member = await ifExists(
        guild.members.fetch({ user: memberId, force: true }),
        RESTJSONErrorCodes.UnknownMember,
      );
      const kinds = Object.keys(NEEDS) as CaseKind[];
      return {
        actor: { userId: actor.userId, rank: rankOf(actor.userId, actor.roleIds) },
        bot: {
          userId: me.id,
          rank: rankOf(me.id, me.roles.cache.keys()),
          can: kinds.filter((kind) => me.permissions.has(NEEDS[kind])),
        },
        member: member && {
          userId: memberId,
          rank: rankOf(memberId, member.roles.cache.keys()),
          isAdministrator: member.permissions.has(PermissionFlagsBits.Administrator),
        },
      };
    },

    async tell(found) {
      const { id, memberId, serverId, told } = found;
      try {
        // Without a channel, this only changes the message that they already have.
        const channelId = told ? null : (await discord.users.createDM(memberId)).id;
        const panel = noticePanel(found, guildOf(discord, serverId).name);
        await publisher.show(noticeKey(id), () => Promise.resolve({ channelId, panel }), id);
        return true;
      } catch {
        return false;
      }
    },

    untell: (found) => publisher.remove(noticeKey(found.id)).catch(() => undefined),

    async carryOut(found, deleteSeconds) {
      const { kind, serverId, memberId, moderatorId, expiresAt } = found;
      const { members, bans } = guildOf(discord, serverId);
      const reason = auditReason(found.number, moderatorId, found.reason);
      switch (kind) {
        case "warning":
          return;
        case "timeout":
          await withPermission(
            members.edit(memberId, { communicationDisabledUntil: expiresAt, reason }),
          );
          return;
        case "kick":
          await withPermission(members.kick(memberId, reason));
          return;
        case "ban":
          await withPermission(
            bans.create(memberId, { deleteMessageSeconds: deleteSeconds, reason }),
          );
      }
    },

    async undo({ kind, serverId, memberId, number }, askedBy, words) {
      const { members, bans } = guildOf(discord, serverId);
      const reason = auditReason(number, askedBy, words);
      if (kind === "ban") {
        await withPermission(
          ifExists(bans.remove(memberId, reason), RESTJSONErrorCodes.UnknownBan),
        );
      } else if (kind === "timeout") {
        const change = members.edit(memberId, { communicationDisabledUntil: null, reason });
        await withPermission(ifExists(change, RESTJSONErrorCodes.UnknownMember));
      }
    },

    async findBan(serverId, memberId) {
      const ban = ifExists(
        guildOf(discord, serverId).bans.fetch({ user: memberId, force: true }),
        RESTJSONErrorCodes.UnknownBan,
      );
      const found = await withPermission(ban);
      return found && { reason: found.reason ?? "No reason given" };
    },

    async purge(channelId, count, authorId) {
      const channel = await discord.channels.fetch(channelId);
      if (!channel?.isTextBased() || channel.isDMBased()) {
        throw new Refusal("There are no messages to delete here.");
      }
      const recent = await withPermission(channel.messages.fetch({ limit: PAGE, cache: false }));
      const oldest = Date.now() - BULK_LIMIT_MS;
      const chosen = recent
        .filter(({ pinned, createdTimestamp }) => !pinned && createdTimestamp > oldest)
        .filter(({ author }) => !authorId || author.id === authorId)
        .first(count);
      if (chosen.length > 0) await withPermission(channel.bulkDelete(chosen));
      return chosen.length;
    },
  };
}
