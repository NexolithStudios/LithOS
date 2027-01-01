import type { ChatInputCommandInteraction } from "discord.js";
import type { ProjectDirectory } from "../../../platform/access/projectDirectory.ts";
import { actorOf } from "../../../platform/discord/actorOf.ts";
import { answer } from "../../../platform/discord/answer.ts";
import { choice, command } from "../../../platform/discord/command.ts";
import type { Feature } from "../../../platform/discord/feature.ts";
import { optionalProjectOption } from "../../core/index.ts";
import type { Boards, Period } from "../services/createBoards.ts";
import { leaderboardPanel } from "./leaderboardPanel.ts";

type Someone = Pick<ChatInputCommandInteraction<"cached">, "member" | "guild">;

export function createLeaderboardFeature(projects: ProjectDirectory, boards: Boards): Feature {
  async function panel({ member, guild }: Someone, projectId: string | null, period: Period) {
    const board = await boards.view(actorOf(member), projectId, period);
    const people = board.standings.map(({ userId }) => userId);
    if (people.length === 0) return leaderboardPanel(board, new Set());
    const here = await guild.members.fetch({ user: people });
    return leaderboardPanel(board, new Set(people.filter((userId) => !here.has(userId))));
  }

  return {
    commands: [
      {
        data: command("leaderboard", "everyone", "Who did the most").addStringOption(
          optionalProjectOption,
        ),
        async execute(interaction) {
          const projectId = interaction.options.getString("project");
          await answer(interaction, () => panel(interaction, projectId, "ever"));
        },
        async autocomplete({ member, options }) {
          const found = await projects.search(actorOf(member), options.getFocused());
          return found.map(({ id, name }) => choice(name, id));
        },
      },
    ],
    components: [
      {
        id: "leaderboard.show",
        async execute(interaction, period, projectId) {
          const chosen = period === "month" ? "month" : "ever";
          await answer(interaction, () => panel(interaction, projectId ?? null, chosen));
        },
      },
    ],
  };
}
