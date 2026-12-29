import {
  ChannelSelectMenuBuilder,
  ChannelType,
  ContainerBuilder,
  RoleSelectMenuBuilder,
} from "discord.js";
import { lines, plain } from "../../../platform/discord/format.ts";
import { button, picker, row, shorten, text } from "../../../platform/discord/panel.ts";
import {
  describeRule,
  isFilter,
  ruleKinds,
  ruleModes,
  rules,
  type RuleKind,
} from "../domain/rules.ts";
import type { Setup } from "../services/createRuleBook.ts";

const MAX_CHANNELS = 25;

const states = { off: "off", watch: "only watching", enforce: "enforced" } as const;

/** `missing` says in words what the bot still needs for some of the rules. */
export function protectionPanel(setup: Setup, missing: readonly string[]): ContainerBuilder {
  const { holdingRoleId, skippedChannelIds } = setup;
  const list = ruleKinds.map((kind) => {
    const { mode, settings } = setup.rules[kind];
    const finds = mode === "off" ? "" : `. ${describeRule(kind, settings).finds}`;
    return `- **${rules[kind].name}:** ${states[mode]}${finds}`;
  });
  const options = ruleKinds.map((kind) => {
    const { name: label, about: description } = rules[kind];
    return { value: kind, label, description };
  });

  const role = new RoleSelectMenuBuilder()
    .setCustomId("rules.holdingRole")
    .setPlaceholder("None")
    .setMinValues(0);
  if (holdingRoleId) role.setDefaultRoles(holdingRoleId);
  const channels = new ChannelSelectMenuBuilder()
    .setCustomId("rules.channels")
    .setPlaceholder("The rules apply everywhere")
    .setChannelTypes(
      ChannelType.GuildText,
      ChannelType.GuildAnnouncement,
      ChannelType.GuildForum,
      ChannelType.GuildVoice,
    )
    .setMinValues(0)
    .setMaxValues(MAX_CHANNELS);
  if (skippedChannelIds.length > 0) channels.setDefaultChannels(...skippedChannelIds);

  return new ContainerBuilder()
    .addTextDisplayComponents(
      text(
        lines(
          "## Protection",
          "Rules that act by themselves. Let a new rule only watch at first: then it writes down what it would have done, in the channel for cases.",
          ...missing.map((need) => `**Some rules still need** ${need}.`),
          ...list,
          "-# They leave administrators, developers and moderators alone. `/permissions` can change that.",
        ),
      ),
    )
    .addActionRowComponents(row(picker("rules.show", "Open a rule", options)))
    .addTextDisplayComponents(
      text(
        "**Holding role**: for people who have to wait. Make a role that can't write anywhere, then choose it here.",
      ),
    )
    .addActionRowComponents(row(role))
    .addTextDisplayComponents(text("**Channels without rules**"))
    .addActionRowComponents(row(channels), row(button("settings.open", "Back")));
}

const sitesIn = (sites: readonly string[]) => shorten(sites.join(", "), 500) || "none";

/** What only some of the rules have. */
function details(kind: RuleKind, { sites, holdingRoleId, rules: set }: Setup): string[] {
  if (kind === "links") {
    return [
      `**Blocked sites:** ${plain(sitesIn(sites.blocked))}`,
      `**Always allowed:** ${plain(sitesIn(sites.allowed))}`,
    ];
  }
  if (kind === "raid" || (kind === "gate" && !set.gate.settings.kick)) {
    const { roleId } = set.raid.settings;
    return [
      `**Holding role:** ${holdingRoleId ? `<@&${holdingRoleId}>` : "none, so nobody has to wait"}`,
      ...(kind === "raid" ? [`**Ping:** ${roleId ? `<@&${roleId}>` : "nobody"}`] : []),
    ];
  }
  if (isFilter(kind)) {
    return ["-# Discord does this one. It writes what it finds into the channel for cases."];
  }
  return [];
}

export function rulePanel(kind: RuleKind, setup: Setup): ContainerBuilder {
  const { name, about } = rules[kind];
  const { mode, settings } = setup.rules[kind];
  const { finds, does } = describeRule(kind, settings);
  const modes = Object.entries(ruleModes).map(([value, label]) => ({ value, label }));
  const buttons = [button(`rules.configure:${kind}`, "Change")];
  if (kind === "links") buttons.push(button("rules.sites", "Blocked and allowed sites"));
  return new ContainerBuilder()
    .addTextDisplayComponents(
      text(
        lines(
          `## ${name}`,
          about,
          `**Looks for:** ${finds}`,
          `**With “${ruleModes.enforce}”:** ${does}.`,
          ...details(kind, setup),
        ),
      ),
    )
    .addActionRowComponents(
      row(picker(`rules.mode:${kind}`, "Off", modes, mode)),
      row(...buttons, button("rules.open", "Back")),
    );
}
