import { RESTJSONErrorCodes, type Client } from "discord.js";
import { Refusal } from "../../../platform/access/refusal.ts";
import { actorOf } from "../../../platform/discord/actorOf.ts";
import type { Guard } from "../services/guard.ts";
import { applyFilter } from "./applyFilter.ts";
import { guildOf, ifExists, withPermission } from "../../../platform/discord/askDiscord.ts";

const REMEMBERED_INVITES = 1_000;

/** Does in Discord what the automatic rules decide. */
export function createGuard(discord: Client): Guard {
  /** The server that an invite leads to. Nothing for an invite that doesn't work. */
  const invites = new Map<string, string | null>();

  async function changeRole(
    change: "addRole" | "removeRole",
    serverId: string,
    options: { readonly user: string; readonly role: string; readonly reason: string },
  ): Promise<void> {
    const { roles, members } = guildOf(discord, serverId);
    if (!roles.cache.has(options.role)) throw new Refusal("The holding role was deleted.");
    await withPermission(ifExists(members[change](options), RESTJSONErrorCodes.UnknownMember));
  }

  return {
    self(serverId) {
      const { me } = guildOf(discord, serverId).members;
      if (!me) throw new Error(`The bot doesn't know itself in server ${serverId}`);
      return actorOf(me);
    },

    async remove(messages) {
      const byChannel = Map.groupBy(messages, ({ channelId }) => channelId);
      const work = [...byChannel].map(async ([channelId, found]) => {
        const channel = await discord.channels.fetch(channelId);
        if (!channel?.isTextBased() || channel.isDMBased()) return;
        const deletion = channel.bulkDelete(found.map(({ messageId }) => messageId));
        await withPermission(ifExists(deletion, RESTJSONErrorCodes.UnknownMessage));
      });
      await Promise.all(work);
    },

    giveRole: (serverId, user, role, reason) =>
      changeRole("addRole", serverId, { user, role, reason }),

    takeRole: (serverId, user, role, reason) =>
      changeRole("removeRole", serverId, { user, role, reason }),

    async pauseInvites(serverId, until) {
      const guild = guildOf(discord, serverId);
      await withPermission(guild.setIncidentActions({ invitesDisabledUntil: until }));
    },

    async leadsElsewhere(serverId, code) {
      let target = invites.get(code);
      if (target === undefined) {
        const invite = await ifExists(discord.fetchInvite(code), RESTJSONErrorCodes.UnknownInvite);
        target = invite?.guild?.id ?? null;
        if (invites.size >= REMEMBERED_INVITES) invites.clear();
        invites.set(code, target);
      }
      return target !== null && target !== serverId;
    },

    async applyFilter(serverId, filter, knownId) {
      // What is set up for a server stays saved when the bot leaves it.
      const guild = discord.guilds.cache.get(serverId);
      return guild ? applyFilter(guild, filter, knownId) : knownId;
    },
  };
}
