import { InteractionContextType, type Client } from "discord.js";
import { answer, save } from "../../../platform/discord/answer.ts";
import { command } from "../../../platform/discord/command.ts";
import type { Feature } from "../../../platform/discord/feature.ts";
import type { Appeals } from "../services/createAppeals.ts";
import { appealForm, noticePanel, ownCasesPanel } from "./memberPanels.ts";

/** What members do about their own cases. Someone who is banned can only do it in direct messages. */
export function createAppealsFeature(appeals: Appeals, discord: Client): Feature {
  const serverName = (serverId: string) => discord.guilds.cache.get(serverId)?.name ?? "a server";

  async function notice(userId: string, caseId: string) {
    const found = await appeals.ownCase(userId, caseId);
    return noticePanel(found, serverName(found.serverId));
  }

  return {
    anywhere: [
      {
        id: "appeal",
        data: command(
          "appeal",
          "everyone",
          "Ask for another look at a warning or a ban",
        ).setContexts(InteractionContextType.Guild, InteractionContextType.BotDM),
        execute: (interaction) =>
          answer(interaction, async () =>
            ownCasesPanel(await appeals.listFor(interaction.user.id), serverName),
          ),
      },
      {
        id: "appeal.show",
        async execute(interaction, id) {
          const caseId = interaction.isStringSelectMenu() ? interaction.values[0] : id;
          await answer(interaction, () => notice(interaction.user.id, caseId ?? ""));
        },
      },
      {
        id: "appeal.write",
        async execute(interaction, caseId = "") {
          if (!interaction.isMessageComponent()) return;
          const found = await appeals.ownCase(interaction.user.id, caseId);
          // An old message can still have the button.
          if (found.appeal) await answer(interaction, () => notice(interaction.user.id, caseId));
          else await interaction.showModal(appealForm(found));
        },
      },
      {
        id: "appeal.send",
        async execute(interaction, caseId = "") {
          if (!interaction.isModalSubmit()) return;
          const { user, fields } = interaction;
          await save(
            interaction,
            () => appeals.send(user.id, caseId, fields.getTextInputValue("text")),
            () => notice(user.id, caseId),
          );
        },
      },
    ],
  };
}
