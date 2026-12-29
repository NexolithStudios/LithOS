import type { LabelBuilder } from "discord.js";
import { form, pickField, roleField, textField } from "../../../platform/discord/form.ts";
import { lengths } from "../domain/cases.ts";
import type { Sites } from "../domain/links.ts";
import {
  rules,
  wordLists,
  type Penalty,
  type RuleKind,
  type RuleSettings,
} from "../domain/rules.ts";

/** Discord allows this many characters in one field. */
const MAX_LIST = 4_000;

const numberField = (id: string, label: string, value: number) =>
  textField(id, label, { max: 3, value: String(value) });

const yesNoField = (id: string, label: string, value: boolean) => {
  const answers = [
    { value: "yes", label: "Yes" },
    { value: "no", label: "No" },
  ];
  return pickField(id, label, answers, value ? "yes" : "no");
};

const listField = (id: string, label: string, entries: readonly string[], hint?: string) =>
  textField(id, label, {
    ...{ max: MAX_LIST, long: true, optional: true, value: entries.join("\n") },
    ...(hint ? { hint } : {}),
  });

const penaltyFields = ({ minutes, points }: Penalty) => {
  const options = lengths.map(({ name, minutes: value }) => ({
    value: String(value),
    label: name,
  }));
  const none = { value: "0", label: "No timeout" };
  return [
    pickField("minutes", "Timeout", [none, ...options], String(minutes)),
    textField("points", "Points", {
      ...{ max: 3, value: String(points) },
      hint: "They count towards the steps under Moderation.",
    }),
  ];
};

/** Everything that can be set, in the order in which people read it. */
const fields: {
  readonly [Kind in RuleKind]: (settings: RuleSettings[Kind]) => readonly LabelBuilder[];
} = {
  spam: (settings) => [
    numberField("messages", "How many messages", settings.messages),
    numberField("seconds", "Within how many seconds", settings.seconds),
    numberField("copies", "Or the same message, how often in a minute", settings.copies),
    ...penaltyFields(settings),
  ],
  links: (settings) => [
    yesNoField("invites", "Remove invites to other servers", settings.invites),
    yesNoField("disguised", "Remove links that pretend to be a known site", settings.disguised),
    ...penaltyFields(settings),
  ],
  gate: ({ days, kick }) => [
    numberField("days", "How many days old an account has to be", days),
    yesNoField("kick", "Kick them instead of letting them wait", kick),
  ],
  raid: ({ joins, seconds, hours, roleId }) => [
    numberField("joins", "How many people join", joins),
    numberField("seconds", "Within how many seconds", seconds),
    numberField("hours", "For how many hours to pause the invites", hours),
    roleField("roleId", "Role that gets a ping", roleId),
  ],
  words: (settings) => [
    listField(
      "words",
      "Words, one per line",
      settings.words,
      "*word* also finds it inside others.",
    ),
    ...penaltyFields(settings),
  ],
  flagged: (settings) => {
    const lists = Object.entries(wordLists).map(([value, label]) => ({ value, label }));
    return [pickField("list", "What to block", lists, settings.list), ...penaltyFields(settings)];
  },
  mentions: (settings) => [
    numberField("limit", "How many mentions are fine", settings.limit),
    ...penaltyFields(settings),
  ],
  suspected: penaltyFields,
};

export const ruleForm = <Kind extends RuleKind>(kind: Kind, settings: RuleSettings[Kind]) =>
  form(`rules.configure:${kind}`, rules[kind].name, ...fields[kind](settings));

export const sitesForm = ({ blocked, allowed }: Sites) =>
  form(
    "rules.sites",
    "Blocked and allowed sites",
    listField("blocked", "Blocked, one per line", blocked, "Such as example.com"),
    listField("allowed", "Always allowed, one per line", allowed, "Such as discord.gg/nexolith"),
  );
