import { isDeepStrictEqual } from "node:util";
import {
  AutoModerationActionType as Action,
  AutoModerationRuleEventType,
  AutoModerationRuleKeywordPresetType as Preset,
  AutoModerationRuleTriggerType as Trigger,
  type AutoModerationRule,
  type AutoModerationTriggerMetadataOptions,
  type Guild,
} from "discord.js";
import { Refusal } from "../../../platform/access/refusal.ts";
import { rules } from "../domain/rules.ts";
import type { Filter } from "../services/guard.ts";
import { withPermission } from "../../../platform/discord/askDiscord.ts";

/** Which kind of rule each filter is in Discord, and how many of them a server can have. */
const triggers = {
  words: { type: Trigger.Keyword, most: 6 },
  flagged: { type: Trigger.KeywordPreset, most: 1 },
  mentions: { type: Trigger.MentionSpam, most: 1 },
  suspected: { type: Trigger.Spam, most: 1 },
} as const;

const presets = {
  slurs: [Preset.Slurs],
  sexual: [Preset.SexualContent, Preset.Slurs],
  swearing: [Preset.Profanity, Preset.SexualContent, Preset.Slurs],
};

function metadataOf(filter: Filter): AutoModerationTriggerMetadataOptions {
  switch (filter.kind) {
    case "words":
      return { keywordFilter: filter.settings.words };
    case "flagged":
      return { presets: presets[filter.settings.list] };
    case "mentions":
      return { mentionTotalLimit: filter.settings.limit };
    case "suspected":
      return {};
  }
}

/** Everything about a rule that can differ, in an order that makes two of them easy to compare. */
interface Wanted {
  readonly metadata: AutoModerationTriggerMetadataOptions;
  readonly blocks: boolean;
  readonly channelId: string;
  readonly roleIds: readonly string[];
  readonly channelIds: readonly string[];
}

/** Discord allows 20 roles and 50 channels to be left out, and accepts none that were deleted. */
function readFilter(filter: Filter, guild: Guild): Wanted {
  const { mode, channelId, skippedRoleIds, skippedChannelIds } = filter;
  if (!channelId || !guild.channels.cache.has(channelId)) {
    throw new Refusal("Choose a channel for cases under Moderation first.");
  }
  const roleIds = skippedRoleIds.filter((id) => guild.roles.cache.has(id));
  const channelIds = skippedChannelIds.filter((id) => guild.channels.cache.has(id));
  return {
    metadata: metadataOf(filter),
    blocks: mode === "enforce",
    channelId,
    roleIds: roleIds.toSorted().slice(0, 20),
    channelIds: channelIds.toSorted().slice(0, 50),
  };
}

/** Every change leaves a trace in Discord's audit log, so it only happens when it is needed. */
function isUpToDate(rule: AutoModerationRule, { metadata, ...wanted }: Wanted): boolean {
  const alert = rule.actions.find(({ type }) => type === Action.SendAlertMessage);
  const known = {
    blocks: rule.actions.some(({ type }) => type === Action.BlockMessage),
    channelId: alert?.metadata.channelId,
    roleIds: [...rule.exemptRoles.keys()].toSorted(),
    channelIds: [...rule.exemptChannels.keys()].toSorted(),
  };
  const sameMetadata = isDeepStrictEqual(
    { ...rule.triggerMetadata, ...metadata },
    { ...rule.triggerMetadata },
  );
  return rule.enabled && sameMetadata && isDeepStrictEqual(known, wanted);
}

/** Only watching means that Discord writes down what it finds, without blocking it. */
function optionsFor({ metadata, blocks, channelId, roleIds, channelIds }: Wanted) {
  const alert = { type: Action.SendAlertMessage, metadata: { channel: channelId } };
  return {
    enabled: true,
    triggerMetadata: metadata,
    actions: blocks ? [{ type: Action.BlockMessage }, alert] : [alert],
    exemptRoles: roleIds,
    exemptChannels: channelIds,
  };
}

/** Makes Discord's AutoMod do what a filter says. Rules that people made themselves stay as they are. */
export async function applyFilter(
  guild: Guild,
  filter: Filter,
  knownId: string | null,
): Promise<string | null> {
  const { autoModerationRules: saved, client } = guild;
  const { type, most } = triggers[filter.kind];
  const alike = (await withPermission(saved.fetch())).filter((rule) => rule.triggerType === type);
  const own = alike.get(knownId ?? "") ?? alike.find((rule) => rule.creatorId === client.user.id);
  if (filter.mode === "off") {
    if (own) await withPermission(own.delete());
    return null;
  }

  const wanted = readFilter(filter, guild);
  if (own) {
    if (!isUpToDate(own, wanted)) await withPermission(own.edit(optionsFor(wanted)));
    return own.id;
  }
  if (alike.size >= most) {
    const names = alike.map(({ name }) => `“${name}”`).join(", ");
    throw new Refusal(
      `Discord doesn't allow another rule like this one. Delete ${names} in Server Settings, AutoMod, then try again.`,
    );
  }
  const created = await withPermission(
    saved.create({
      ...optionsFor(wanted),
      name: `Sentinel: ${rules[filter.kind].name}`,
      triggerType: type,
      eventType: AutoModerationRuleEventType.MessageSend,
    }),
  );
  return created.id;
}
