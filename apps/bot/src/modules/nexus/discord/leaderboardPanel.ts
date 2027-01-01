import { ContainerBuilder } from "discord.js";
import { lines, plain } from "../../../platform/discord/format.ts";
import { button, row, text } from "../../../platform/discord/panel.ts";
import { xpText } from "../domain/levels.ts";
import { periods, type Board, type Period } from "../services/createBoards.ts";

const SHOWN = 10;

/** `left` are people who aren't in the server anymore. */
export function leaderboardPanel(board: Board, left: ReadonlySet<string>): ContainerBuilder {
  const { project, period, standings, own } = board;
  const list = standings.filter(({ userId }) => !left.has(userId)).slice(0, SHOWN);
  const { xp: ownXp = 0, place = 0 } = own ?? {};
  const ownPlace =
    place - standings.filter(({ userId, xp }) => left.has(userId) && xp > ownXp).length;

  const panel = new ContainerBuilder().addTextDisplayComponents(
    text(
      lines(
        project ? `## Leaderboard of ${plain(project.name)}` : "## Leaderboard",
        ...list.map(({ userId, xp }, index) => `${index + 1}. <@${userId}> · ${xpText(xp)}`),
        list.length === 0 && "Nobody has any XP here yet.",
        ownPlace > SHOWN && `-# You are #${ownPlace} with ${xpText(ownXp)}.`,
      ),
    ),
  );
  const buttons = Object.entries(periods).map(([value, label]) =>
    button(
      project ? `leaderboard.show:${value}:${project.id}` : `leaderboard.show:${value}`,
      label,
    ).setDisabled((value as Period) === period),
  );
  return panel.addActionRowComponents(row(...buttons));
}
