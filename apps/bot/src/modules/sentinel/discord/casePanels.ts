import {
  ButtonStyle,
  ContainerBuilder,
  TimestampStyles,
  time,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import { ago, facts, lines, link, plain } from "../../../platform/discord/format.ts";
import { form, pickField, textField } from "../../../platform/discord/form.ts";
import { button, note, picker, row, shorten, text } from "../../../platform/discord/panel.ts";
import { MAX_REASON, caseKinds, evidence } from "../domain/cases.ts";
import type { Case } from "../services/createCaseBook.ts";
import type { Outcome } from "../services/createModeration.ts";

const SHOWN_EVENTS = 8;
const SHOWN_CASES = 15;
/** Discord allows this many characters in one panel. */
const MAX_PANEL = 4_000;

const quote = (words: string) =>
  plain(shorten(words, 1_000))
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

export const until = (date: Date) => time(date, TimestampStyles.FullDateShortTime);

export const caseName = ({ number, kind }: Pick<Case, "number" | "kind">) =>
  `Case ${number}: ${caseKinds[kind].name}`;

/** Nothing for warnings and kicks, unless there is something special about them. */
function describeStatus({ status, kind, expiresAt }: Case): string | null {
  switch (status) {
    case "attempted":
      return "Discord didn't confirm it";
    case "active":
      return expiresAt ? `Until ${until(expiresAt)}` : "Has no end";
    case "done":
      return kind === "ban" || kind === "timeout" ? "Over" : null;
    case "revoked":
      return "Taken back";
  }
}

function describeAppeal({ status, text: words, reviewerId, answer }: NonNullable<Case["appeal"]>) {
  const by = reviewerId ? ` by <@${reviewerId}>` : "";
  const state = status === "waiting" ? "waiting for an answer" : `${status}${by}`;
  return lines(`**Appeal**, ${state}${answer ? `: ${plain(answer)}` : ""}`, quote(words));
}

/** Everything about a case, for people who moderate. */
export function caseCard(found: Case): ContainerBuilder {
  const { id, memberId, memberName, moderatorId, points, status, told, appeal } = found;
  const message = found.evidence ? evidence.parse(found.evidence) : null;
  const state = describeStatus(found);
  const history = found.events.slice(-SHOWN_EVENTS).map((event) => {
    const who = event.actorId ? `<@${event.actorId}>` : "The bot";
    const words = event.after ? `: ${plain(shorten(event.after, 150))}` : "";
    return `-# ${ago(event.createdAt)} ${who} ${event.summary}${words}`;
  });
  const content = lines(
    `### ${caseName(found)}`,
    facts({
      Member: `<@${memberId}> (${plain(memberName)})`,
      By: moderatorId && `<@${moderatorId}>`,
      Points: points > 0 ? String(points) : null,
    }),
    state && `**Status:** ${state}`,
    `**Reason:** ${plain(found.reason)}`,
    message && `**About ${link("this message", message.link)}**`,
    message?.text && quote(message.text),
    appeal && describeAppeal(appeal),
    ...history,
    !told && "-# The member didn't get a message about it.",
  );

  const buttons: MessageActionRowComponentBuilder[] = [];
  if (status !== "revoked") {
    buttons.push(button(`case.reason:${id}`, "Change the reason"));
    if (appeal?.status === "waiting") {
      buttons.push(
        button(`case.revoke:${id}`, "Accept and take it back", ButtonStyle.Success),
        button(`appeal.decline:${id}`, "Decline the appeal", ButtonStyle.Danger),
      );
    } else buttons.push(button(`case.revoke:${id}`, "Take it back", ButtonStyle.Danger));
  }
  buttons.push(button(`case.history:${memberId}`, "History"));
  return new ContainerBuilder()
    .addTextDisplayComponents(text(shorten(content, MAX_PANEL)))
    .addActionRowComponents(row(...buttons));
}

/** What a moderator sees after a command. */
export function outcomePanel({ done, next, problem }: Outcome): ContainerBuilder {
  const cases = next ? [done, next] : [done];
  const described = cases.map(({ number, kind, memberId, told, expiresAt }) => {
    const end = expiresAt ? ` until ${until(expiresAt)}` : "";
    const heard = told
      ? "They got a message about it."
      : "Discord didn't deliver my message, so they don't know why.";
    return `**Case ${number}:** ${caseKinds[kind].did} <@${memberId}>${end}. ${heard}`;
  });
  const content = lines(
    ...described,
    next && `-# Case ${next.number} happened by itself: ${next.reason}.`,
    problem && `Their warnings call for more, but that didn't work. ${problem}`,
  );
  const buttons = cases.map(({ id, number }) => button(`case.open:${id}`, `Open case ${number}`));
  return new ContainerBuilder()
    .addTextDisplayComponents(text(content))
    .addActionRowComponents(row(...buttons));
}

/** Everything that is known about a member. */
export function historyPanel(memberId: string, cases: readonly Case[]): ContainerBuilder {
  if (cases.length === 0) return note(`There are no cases about <@${memberId}>.`);
  const shown = cases.slice(0, SHOWN_CASES).map((found) => {
    const { number, kind, points, reason, createdAt } = found;
    const what = points > 0 ? `${caseKinds[kind].name} (${points})` : caseKinds[kind].name;
    const state = describeStatus(found);
    const words = plain(shorten(reason, 80));
    return `- **${number}** ${what}, ${ago(createdAt)}. ${state ? `${state}. ` : ""}${words}`;
  });
  const hidden = cases.length - shown.length;
  const content = lines(
    `### History of <@${memberId}>`,
    "-# A number in brackets says how many points it counts.",
    ...shown,
    hidden > 0 && `- and ${hidden} older ones`,
  );
  const options = cases.map((found) => {
    return { value: found.id, label: caseName(found), description: found.reason };
  });
  return new ContainerBuilder()
    .addTextDisplayComponents(text(shorten(content, MAX_PANEL)))
    .addActionRowComponents(row(picker("case.open", "Open a case", options)));
}

/** Every reason is shown to the member too, so the forms say so. */
const reasonField = (label: string, value?: string) =>
  textField("reason", label, { max: MAX_REASON, long: true, value });

export const reasonForm = ({ id, number, reason }: Case) =>
  form(
    `case.reason:${id}`,
    `Reason of case ${number}`,
    reasonField("The member can read this", reason),
  );

export const revokeForm = ({ id, number }: Case) =>
  form(
    `case.revoke:${id}`,
    `Take back case ${number}`,
    reasonField("Why? The member can read this"),
  );

export const declineForm = ({ id, number }: Case) =>
  form(
    `appeal.decline:${id}`,
    `Appeal of case ${number}`,
    reasonField("Why not? The member can read this"),
  );

/** Opens from the menu of a message, which becomes the evidence. */
export const warnForm = (address: string) =>
  form(
    `case.warn:${address}`,
    "Warn member",
    reasonField("Reason. The member can read this"),
    pickField(
      "points",
      "Points",
      ["1", "2", "3", "5", "10"].map((points) => ({ value: points, label: points })),
      "1",
    ),
  );
