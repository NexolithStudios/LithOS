import { ContainerBuilder } from "discord.js";
import { lines, plain } from "../../../platform/discord/format.ts";
import { form, textField } from "../../../platform/discord/form.ts";
import { button, note, picker, row, text } from "../../../platform/discord/panel.ts";
import { caseKinds } from "../domain/cases.ts";
import type { Case } from "../services/createCaseBook.ts";
import { caseName, until } from "./casePanels.ts";

/** What the member gets to see of their case. It doesn't say who the moderator was. */
export function noticePanel(found: Case, serverName: string): ContainerBuilder {
  const { id, kind, status, number, reason, expiresAt, appeal } = found;
  const { name, youGot } = caseKinds[kind];
  if (status === "revoked") {
    const why = found.events.at(-1)?.after;
    return note(
      lines(
        `### Your ${name.toLowerCase()} in ${plain(serverName)} was taken back`,
        why && `**Why:** ${plain(why)}`,
        kind === "ban" && "You can join again with an invite.",
        `-# Case ${number}`,
      ),
    );
  }

  const panel = note(
    lines(
      `### ${youGot} ${plain(serverName)}`,
      `**Reason:** ${plain(reason)}`,
      expiresAt && `**Until:** ${until(expiresAt)}`,
      appeal?.status === "waiting" && "**Your appeal** is waiting for an answer.",
      appeal?.answer && `**Your appeal** was declined: ${plain(appeal.answer)}`,
      `-# Case ${number}`,
    ),
  );
  if (!appeal) return panel.addActionRowComponents(row(button(`appeal.write:${id}`, "Appeal")));
  if (appeal.status !== "waiting") return panel;
  return panel.addActionRowComponents(row(button(`appeal.show:${id}`, "Is there an answer?")));
}

type OwnCase = Pick<Case, "id" | "number" | "kind" | "reason" | "serverId">;

/** What a member could appeal, in every server that the bot looks after. */
export function ownCasesPanel(
  cases: readonly OwnCase[],
  serverName: (serverId: string) => string,
): ContainerBuilder {
  if (cases.length === 0) return note("There is nothing that you could appeal.");
  const options = cases.map((found) => ({
    value: found.id,
    label: `${caseName(found)} in ${serverName(found.serverId)}`,
    description: found.reason,
  }));
  return new ContainerBuilder()
    .addTextDisplayComponents(text("Which case should someone look at again?"))
    .addActionRowComponents(row(picker("appeal.show", "Choose a case", options)));
}

export const appealForm = ({ id, number }: Case) =>
  form(
    `appeal.send:${id}`,
    `Appeal case ${number}`,
    textField("text", "Why should we look at this again?", { max: 1_500, long: true }),
  );
