import {
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type AnySelectMenuInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import type { AccessEditor } from "../access/createAccessEditor.ts";
import type { StudioRole } from "../access/studioRoles.ts";
import { actorOf } from "../discord/actorOf.ts";
import { answer, save } from "../discord/answer.ts";
import type { Component, Feature } from "../discord/feature.ts";
import { demandPosting } from "../discord/ownPermissions.ts";
import type { Option } from "../discord/panel.ts";
import type { ServerSettings } from "./createServerSettings.ts";
import { settingsPanel } from "./settingsPanel.ts";

type Someone = Pick<ChatInputCommandInteraction<"cached">, "member" | "guild">;
type Change = (menu: AnySelectMenuInteraction<"cached">, argument: string) => Promise<void>;

/** `pages` are the settings of modules: what the button says, and the component it opens. */
export function createSettingsFeature(
  settings: ServerSettings,
  editor: AccessEditor,
  pages: readonly Option[],
): Feature {
  async function panel({ member, guild }: Someone) {
    const view = await settings.view(actorOf(member));
    // Roles and channels that were deleted in Discord can't be shown in a menu.
    const bindings = view.bindings.filter((binding) =>
      guild.roles.cache.has(binding.discordRoleId),
    );
    const staffLogChannelId = guild.channels.cache.get(view.staffLogChannelId ?? "")?.id ?? null;
    return settingsPanel({ ...view, bindings, staffLogChannelId }, pages);
  }

  const menu = (id: string, change: Change): Component => ({
    id,
    async execute(interaction, argument = "") {
      if (!interaction.isAnySelectMenu()) return;
      await save(
        interaction,
        () => change(interaction, argument),
        () => panel(interaction),
      );
    },
  });

  return {
    commands: [
      {
        data: new SlashCommandBuilder()
          .setName("settings")
          .setDescription("Choose who is staff, and see what changed")
          .setContexts(InteractionContextType.Guild)
          .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
        execute: (interaction) => answer(interaction, () => panel(interaction)),
      },
    ],
    components: [
      {
        id: "settings.open",
        execute: (interaction) => answer(interaction, () => panel(interaction)),
      },
      menu("settings.roles", async ({ member, values }, studioRole) => {
        await editor.setRoles(actorOf(member), studioRole as StudioRole, values);
      }),
      menu("settings.staffLog", async ({ member, guild, values }) => {
        const [channelId = null] = values;
        if (channelId) demandPosting(guild, channelId);
        await settings.setStaffLog(actorOf(member), channelId);
      }),
    ],
  };
}
