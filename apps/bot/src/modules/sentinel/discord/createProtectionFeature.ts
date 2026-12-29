import { PermissionFlagsBits, type ChatInputCommandInteraction, type Guild } from "discord.js";
import { Refusal } from "../../../platform/access/refusal.ts";
import { actorOf } from "../../../platform/discord/actorOf.ts";
import { answer, save } from "../../../platform/discord/answer.ts";
import { switchesOff, type SwitchName } from "../../../platform/discord/createDiscordClient.ts";
import type { Feature } from "../../../platform/discord/feature.ts";
import { answersIn } from "../../../platform/discord/form.ts";
import { demandGiving, demandPinging } from "../../../platform/discord/ownPermissions.ts";
import { ruleKinds, ruleModes, type RuleKind, type RuleMode } from "../domain/rules.ts";
import type { RuleBook } from "../services/createRuleBook.ts";
import { ruleForm, sitesForm } from "./ruleForms.ts";
import { protectionPanel, rulePanel } from "./rulePanels.ts";

const permissions = {
  "Manage Messages": PermissionFlagsBits.ManageMessages,
  "Timeout Members": PermissionFlagsBits.ModerateMembers,
  "Manage Roles": PermissionFlagsBits.ManageRoles,
  "Kick Members": PermissionFlagsBits.KickMembers,
  "Manage Server": PermissionFlagsBits.ManageGuild,
} as const;

interface Needs {
  readonly permissions: readonly (keyof typeof permissions)[];
  readonly switches: readonly SwitchName[];
}

const reading: Needs = {
  permissions: ["Manage Messages", "Timeout Members"],
  switches: ["Message Content Intent"],
};
const filtering: Needs = { permissions: ["Manage Server", "Timeout Members"], switches: [] };

/** What the bot can't do without, for each rule. */
const needs: Readonly<Record<RuleKind, Needs>> = {
  spam: reading,
  links: reading,
  gate: { permissions: ["Manage Roles", "Kick Members"], switches: ["Server Members Intent"] },
  raid: { permissions: ["Manage Server", "Manage Roles"], switches: ["Server Members Intent"] },
  words: filtering,
  flagged: filtering,
  mentions: filtering,
  suspected: filtering,
};

/** What is missing for some rules, in words. Empty when they can all work. */
function missingFor(guild: Guild, kinds: readonly RuleKind[]): string[] {
  const has = guild.members.me?.permissions;
  const off = switchesOff(guild.client);
  const wanted = kinds.map((kind) => needs[kind]);
  const names = new Set(wanted.flatMap((need) => need.permissions));
  const denied = [...names].filter((name) => !has?.has(permissions[name]));
  const switches = off.filter((name) => wanted.some((need) => need.switches.includes(name)));
  return [
    ...(denied.length > 0 ? [`${denied.join(", ")} for my role, in Server Settings`] : []),
    ...(switches.length > 0
      ? [`the ${switches.join(" and the ")}, in the Developer Portal under Bot. Then restart me`]
      : []),
  ];
}

const isKind = (value: string): value is RuleKind => ruleKinds.some((kind) => kind === value);
const isMode = (value: string): value is RuleMode => value in ruleModes;

function requireKind(value = ""): RuleKind {
  if (isKind(value)) return value;
  throw new Refusal("I don't know that rule.");
}

type Someone = Pick<ChatInputCommandInteraction<"cached">, "member" | "guild">;

/** The page that `/settings` opens for the automatic rules. */
export const protectionPage = { label: "Protection", value: "rules.open" };

export function createProtectionFeature(ruleBook: RuleBook): Feature {
  async function overview({ member, guild }: Someone) {
    const setup = await ruleBook.view(actorOf(member));
    // A role or a channel that was deleted in Discord can't be shown in a menu.
    const holdingRoleId = guild.roles.cache.get(setup.holdingRoleId ?? "")?.id ?? null;
    const skippedChannelIds = setup.skippedChannelIds.filter((id) => guild.channels.cache.has(id));
    const shown = { ...setup, holdingRoleId, skippedChannelIds };
    return protectionPanel(shown, missingFor(guild, ruleKinds));
  }

  const page = async ({ member }: Pick<Someone, "member">, kind: RuleKind) =>
    rulePanel(kind, await ruleBook.view(actorOf(member)));

  return {
    components: [
      {
        id: protectionPage.value,
        execute: (interaction) => answer(interaction, () => overview(interaction)),
      },
      {
        id: "rules.show",
        async execute(interaction) {
          const [kind] = interaction.isStringSelectMenu() ? interaction.values : [];
          await answer(interaction, () => page(interaction, requireKind(kind)));
        },
      },
      {
        id: "rules.mode",
        async execute(interaction, argument) {
          const kind = requireKind(argument);
          const [mode = ""] = interaction.isStringSelectMenu() ? interaction.values : [];
          await save(
            interaction,
            async () => {
              if (!isMode(mode)) throw new Refusal("I don't know that mode.");
              const missing = mode === "off" ? [] : missingFor(interaction.guild, [kind]);
              if (missing.length > 0) {
                throw new Refusal(`For this rule I still need ${missing.join(". I also need ")}.`);
              }
              await ruleBook.setMode(actorOf(interaction.member), kind, mode);
            },
            () => page(interaction, kind),
          );
        },
      },
      {
        id: "rules.configure",
        async execute(interaction, argument) {
          const kind = requireKind(argument);
          const setup = await ruleBook.view(actorOf(interaction.member));
          await interaction.showModal(ruleForm(kind, setup.rules[kind].settings));
        },
      },
      {
        id: "rules.sites",
        async execute(interaction) {
          const { sites } = await ruleBook.view(actorOf(interaction.member));
          await interaction.showModal(sitesForm(sites));
        },
      },
      {
        id: "rules.holdingRole",
        async execute(interaction) {
          const [roleId = null] = interaction.isRoleSelectMenu() ? interaction.values : [];
          await save(
            interaction,
            async () => {
              if (roleId) demandGiving(interaction.guild, roleId);
              await ruleBook.setHoldingRole(actorOf(interaction.member), roleId);
            },
            () => overview(interaction),
          );
        },
      },
      {
        id: "rules.channels",
        async execute(interaction) {
          const channelIds = interaction.isChannelSelectMenu() ? interaction.values : [];
          await save(
            interaction,
            () => ruleBook.setSkippedChannels(actorOf(interaction.member), channelIds),
            () => overview(interaction),
          );
        },
      },
    ],
    forms: [
      {
        id: "rules.configure",
        async execute(interaction, argument) {
          const kind = requireKind(argument);
          const answers = answersIn(interaction);
          const { roleId } = answers;
          await save(
            interaction,
            async () => {
              if (typeof roleId === "string") demandPinging(interaction.guild, roleId);
              await ruleBook.configure(actorOf(interaction.member), kind, answers);
            },
            () => page(interaction, kind),
          );
        },
      },
      {
        id: "rules.sites",
        async execute(interaction) {
          const blocked = interaction.fields.getTextInputValue("blocked");
          const allowed = interaction.fields.getTextInputValue("allowed");
          await save(
            interaction,
            () => ruleBook.setSites(actorOf(interaction.member), blocked, allowed),
            () => page(interaction, "links"),
          );
        },
      },
    ],
  };
}
