import { InteractionContextType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { Choice } from "./feature.ts";
import { shorten } from "./panel.ts";

/**
 * Discord shows team commands to people with this permission. Server Settings, Integrations can
 * change that. It only decides who sees a command: the services check who may use it.
 */
const AUDIENCES = {
  everyone: null,
  team: PermissionFlagsBits.ManageMessages,
  moderators: PermissionFlagsBits.ModerateMembers,
  administrators: PermissionFlagsBits.ManageGuild,
} as const;

export function command(name: string, audience: keyof typeof AUDIENCES, description: string) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(AUDIENCES[audience]);
}

export const choice = (name: string, value: string): Choice => ({
  name: shorten(name, 100),
  value,
});
