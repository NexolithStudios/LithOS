import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  PermissionFlagsBits,
} from "discord.js";
import type { Actor } from "../../../platform/access/actor.ts";
import { actorOf } from "../../../platform/discord/actorOf.ts";
import { answer, answerAside, save } from "../../../platform/discord/answer.ts";
import { choice } from "../../../platform/discord/command.ts";
import type { Component, Feature, Form } from "../../../platform/discord/feature.ts";
import { messageAddress, messageLink } from "../../../platform/discord/messageAddress.ts";
import type { CaseKind } from "../domain/cases.ts";
import type { Appeals } from "../services/createAppeals.ts";
import type { Case } from "../services/createCaseBook.ts";
import type { Moderation, Punishment } from "../services/createModeration.ts";
import * as panels from "./casePanels.ts";
import { moderationCommand } from "./moderationCommand.ts";

const FORM_MS = 15 * 60_000;

interface Services {
  readonly moderation: Moderation;
  readonly appeals: Appeals;
}

/** Everything that moderators do: commands, menus, and the buttons on cases. */
export function createModerationFeature({ moderation, appeals }: Services): Feature {
  /**
   * Discord sends the text of a message only when someone opens its menu, so it waits here for the
   * form. After a restart in between, the case still has a link to the message.
   */
  const texts = new Map<string, string>();

  const punish = async (actor: Actor, wanted: Punishment) =>
    panels.outcomePanel(await moderation.punish(actor, wanted));

  const history = async (actor: Actor, memberId: string) =>
    panels.historyPanel(memberId, await moderation.history(actor, memberId));

  const card = async (actor: Actor, id: string) =>
    panels.caseCard(await moderation.find(actor, id));

  const asks = (
    id: string,
    open: (found: Case) => ReturnType<typeof panels.reasonForm>,
  ): Component => ({
    id,
    async execute(interaction, caseId = "") {
      const found = await moderation.findToChange(actorOf(interaction.member), caseId);
      await interaction.showModal(open(found));
    },
  });

  const changes = (
    id: string,
    change: (actor: Actor, caseId: string, reason: string) => Promise<void>,
  ): Form => ({
    id,
    async execute(interaction, caseId = "") {
      const actor = actorOf(interaction.member);
      const reason = interaction.fields.getTextInputValue("reason");
      await save(
        interaction,
        () => change(actor, caseId, reason),
        () => card(actor, caseId),
      );
    },
  });

  return {
    commands: [
      {
        data: moderationCommand,
        async execute(interaction) {
          const { options, channelId } = interaction;
          const actor = actorOf(interaction.member);
          const memberId = () => options.getUser("member", true).id;
          const reason = () => options.getString("reason", true);
          await answer(interaction, async () => {
            const action = options.getSubcommand();
            switch (action) {
              case "case": {
                const number = options.getInteger("number", true);
                return panels.caseCard(await moderation.find(actor, number));
              }
              case "history":
                return history(actor, memberId());
              case "unban": {
                const who = options.getString("member", true).trim();
                return panels.caseCard(await moderation.unban(actor, who, reason()));
              }
              case "purge": {
                const deleted = await moderation.purge(actor, {
                  channelId,
                  count: options.getInteger("count", true),
                  authorId: options.getUser("member")?.id ?? null,
                  reason: reason(),
                });
                return `Messages deleted: ${deleted}`;
              }
            }
            return punish(actor, {
              kind: action === "warn" ? "warning" : (action as CaseKind),
              memberId: memberId(),
              reason: reason(),
              minutes: options.getInteger("length"),
              points: options.getInteger("points"),
              deleteSeconds: options.getInteger("delete"),
            });
          });
        },
        async autocomplete({ member, options }) {
          const typed = options.getFocused().toLowerCase();
          const bans = await moderation.activeBans(actorOf(member));
          return bans
            .filter(({ memberName, memberId }) => `${memberName} ${memberId}`.includes(typed))
            .map((ban) =>
              choice(`${ban.memberName}, case ${ban.number}: ${ban.reason}`, ban.memberId),
            );
        },
      },
    ],

    messageCommands: [
      {
        data: new ContextMenuCommandBuilder()
          .setName("Warn member")
          .setType(ApplicationCommandType.Message)
          .setContexts(InteractionContextType.Guild)
          .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
        async execute(interaction) {
          const { targetMessage: message } = interaction;
          texts.set(message.id, message.content);
          setTimeout(() => texts.delete(message.id), FORM_MS).unref();
          await interaction.showModal(
            panels.warnForm(`${message.author.id}:${messageAddress(message)}`),
          );
        },
      },
    ],

    userCommands: [
      {
        data: new ContextMenuCommandBuilder()
          .setName("View history")
          .setType(ApplicationCommandType.User)
          .setContexts(InteractionContextType.Guild)
          .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
        execute: (interaction) =>
          answer(interaction, () => history(actorOf(interaction.member), interaction.targetId)),
      },
    ],

    components: [
      asks("case.reason", panels.reasonForm),
      asks("case.revoke", panels.revokeForm),
      asks("appeal.decline", panels.declineForm),
      {
        id: "case.open",
        async execute(interaction, id) {
          const caseId = interaction.isStringSelectMenu() ? interaction.values[0] : id;
          await answer(interaction, () => card(actorOf(interaction.member), caseId ?? ""));
        },
      },
      {
        id: "case.history",
        async execute(interaction, memberId = "") {
          await answerAside(interaction, () => history(actorOf(interaction.member), memberId));
        },
      },
    ],

    forms: [
      changes("case.reason", (actor, id, reason) => moderation.changeReason(actor, id, reason)),
      changes("case.revoke", (actor, id, reason) => moderation.revoke(actor, id, reason)),
      changes("appeal.decline", (actor, id, reason) => appeals.decline(actor, id, reason)),
      {
        id: "case.warn",
        async execute(interaction, memberId = "", channelId = "", messageId = "") {
          const { fields, member, guildId } = interaction;
          const link = messageLink(guildId, channelId, messageId);
          const wanted: Punishment = {
            kind: "warning",
            minutes: null,
            memberId,
            reason: fields.getTextInputValue("reason"),
            points: Number(fields.getStringSelectValues("points")[0]),
            evidence: { text: texts.get(messageId) ?? "", link },
          };
          await answer(interaction, () => punish(actorOf(member), wanted));
        },
      },
    ],
  };
}
