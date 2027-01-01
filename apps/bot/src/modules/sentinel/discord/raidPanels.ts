import { ButtonStyle, ContainerBuilder } from "discord.js";
import { ago, lines, people } from "../../../platform/discord/format.ts";
import { button, note, row, text } from "../../../platform/discord/panel.ts";
import { amount } from "../../../platform/words.ts";
import { describeRule } from "../domain/rules.ts";
import type { Raid } from "../services/createRaids.ts";
import type { Setup } from "../services/createRuleBook.ts";
import { until } from "./casePanels.ts";

const SHOWN_PEOPLE = 15;

const titles = {
  open: "Many people are joining",
  over: "The raid is over",
  dismissed: "This was a false alarm",
  cleared: "Everyone who joined gets kicked",
} as const;

/** The message about a raid, for staff. It stays up to date. */
export function raidPanel(raid: Raid, { rules, holdingRoleId }: Setup): ContainerBuilder {
  const { id, status, joins, startedAt, endedAt, pausedUntil, decidedById } = raid;
  const { mode, settings } = rules.raid;
  const paused = pausedUntil !== null && pausedUntil > new Date();
  const undecided = status === "open" || status === "over";
  const end = status !== "open" && endedAt ? `, until ${until(endedAt)}` : "";
  const latest = joins.slice(-SHOWN_PEOPLE).map(({ memberId }) => memberId);
  const hidden = joins.length - latest.length;
  const content = lines(
    `### ${titles[status]}`,
    `**${amount(joins.length, "account")}** joined since ${until(startedAt)}${end}.`,
    `**Latest:** ${people(latest)}${hidden > 0 ? ` and ${hidden} before them` : ""}`,
    paused && `**Invites:** paused. They work again ${ago(pausedUntil)}.`,
    !paused && undecided && "**Invites:** they work.",
    undecided && mode === "enforce" && holdingRoleId && `They all wait with <@&${holdingRoleId}>.`,
    undecided &&
      mode !== "enforce" &&
      `-# I only watch for now. With “Enforce”: ${describeRule("raid", settings).does}.`,
    decidedById && `-# <@${decidedById}> decided this.`,
  );

  const buttons = paused
    ? [button(`raid.open:${id}`, "Open the invites")]
    : undecided
      ? [button(`raid.pause:${id}`, "Pause the invites")]
      : [];
  if (undecided) {
    buttons.push(
      button(`raid.dismiss:${id}`, "False alarm", ButtonStyle.Success),
      button(`raid.ask:${id}`, "Kick everyone", ButtonStyle.Danger),
    );
  }
  const panel = new ContainerBuilder().addTextDisplayComponents(text(content));
  return buttons.length > 0 ? panel.addActionRowComponents(row(...buttons)) : panel;
}

/** Asks once more, because this is about many people at once. */
export function confirmClearPanel({ id, joins }: Raid): ContainerBuilder {
  const count = amount(joins.length, "account");
  return note(
    lines(
      `### Kick ${count}?`,
      "That's everyone who joined during the raid and is still here. Each of them gets a case, but no message.",
    ),
  ).addActionRowComponents(row(button(`raid.clear:${id}`, `Kick ${count}`, ButtonStyle.Danger)));
}

/** While the rule about young accounts only watches. */
export const youngPanel = (memberId: string, why: string, does: string) =>
  note(
    lines(
      `**Young accounts:** <@${memberId}> joined, and ${why}.`,
      `-# I only watch for now. With “Enforce”: ${does}.`,
    ),
  );

export function heldPanel(memberId: string, why: string, end: Date): ContainerBuilder {
  const content = `**Young accounts:** <@${memberId}> has to wait, because ${why}. That ends by itself ${ago(end)}.`;
  return note(content).addActionRowComponents(row(button(`gate.letIn:${memberId}`, "Let them in")));
}
