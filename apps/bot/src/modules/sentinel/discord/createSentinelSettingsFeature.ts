import { PermissionFlagsBits, type ChatInputCommandInteraction } from "discord.js";
import { Refusal } from "../../../platform/access/refusal.ts";
import { actorOf } from "../../../platform/discord/actorOf.ts";
import { answer, save } from "../../../platform/discord/answer.ts";
import type { Feature } from "../../../platform/discord/feature.ts";
import { demandPosting, demandPrivate } from "../../../platform/discord/ownPermissions.ts";
import { describeSanction, sanctions } from "../domain/cases.ts";
import type { RuleBook } from "../services/createRuleBook.ts";
import type { SentinelSettings } from "../services/createSentinelSettings.ts";
import { sentinelPanel, stepForm } from "./settingsPanel.ts";

/** What the bot's role needs for moderation, with the names that Discord shows. */
const WANTED = [
  ["Timeout Members", PermissionFlagsBits.ModerateMembers],
  ["Kick Members", PermissionFlagsBits.KickMembers],
  ["Ban Members", PermissionFlagsBits.BanMembers],
  ["Manage Messages", PermissionFlagsBits.ManageMessages],
  ["Read Message History", PermissionFlagsBits.ReadMessageHistory],
  ["View Audit Log", PermissionFlagsBits.ViewAuditLog],
] as const;

type Someone = Pick<ChatInputCommandInteraction<"cached">, "member" | "guild">;

/** The page that `/settings` opens for Sentinel. */
export const moderationPage = { label: "Moderation", value: "sentinel.settings" };

export function createSentinelSettingsFeature(
  settings: SentinelSettings,
  ruleBook: RuleBook,
): Feature {
  async function panel({ member, guild }: Someone) {
    const view = await settings.view(actorOf(member));
    // A channel that was deleted in Discord can't be shown in a menu.
    const channelId = guild.channels.cache.get(view.channelId ?? "")?.id ?? null;
    const has = guild.members.me?.permissions;
    const missing = WANTED.filter(([, permission]) => !has?.has(permission)).map(([name]) => name);
    return sentinelPanel({ ...view, channelId }, missing);
  }

  return {
    components: [
      {
        id: moderationPage.value,
        execute: (interaction) => answer(interaction, () => panel(interaction)),
      },
      {
        id: "sentinel.channel",
        async execute(interaction) {
          const [channelId = null] = interaction.isChannelSelectMenu() ? interaction.values : [];
          await save(
            interaction,
            async () => {
              if (channelId) {
                demandPrivate(interaction.guild, channelId);
                demandPosting(interaction.guild, channelId);
              } else await ruleBook.demandAllOff(interaction.guildId);
              await settings.setChannel(actorOf(interaction.member), channelId);
              await ruleBook.applyAll(interaction.guildId);
            },
            () => panel(interaction),
          );
        },
      },
      {
        id: "sentinel.addStep",
        async execute(interaction) {
          await interaction.showModal(stepForm());
        },
      },
      {
        id: "sentinel.removeStep",
        async execute(interaction) {
          const [id = ""] = interaction.isStringSelectMenu() ? interaction.values : [];
          await save(
            interaction,
            () => settings.removeStep(actorOf(interaction.member), id),
            () => panel(interaction),
          );
        },
      },
    ],
    forms: [
      {
        id: "sentinel.step",
        async execute(interaction) {
          const { fields, member } = interaction;
          const [chosen] = fields.getStringSelectValues("sanction");
          const sanction = sanctions.find((known) => describeSanction(known) === chosen);
          const points = Number(fields.getTextInputValue("points"));
          const days = Number(fields.getTextInputValue("days"));
          await save(
            interaction,
            async () => {
              if (!sanction) throw new Refusal("Choose what happens then.");
              await settings.addStep(actorOf(member), { ...sanction, points, days });
            },
            () => panel(interaction),
          );
        },
      },
    ],
  };
}
