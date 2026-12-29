import { PermissionFlagsBits } from "discord.js";
import type { Actor } from "../../../platform/access/actor.ts";
import { Refusal } from "../../../platform/access/refusal.ts";
import { actorOf } from "../../../platform/discord/actorOf.ts";
import { answer, answerAside, save } from "../../../platform/discord/answer.ts";
import type { Component, Feature } from "../../../platform/discord/feature.ts";
import type { Gate } from "../services/createGate.ts";
import type { Raid, Raids } from "../services/createRaids.ts";
import type { RuleBook } from "../services/createRuleBook.ts";
import { confirmClearPanel, raidPanel } from "./raidPanels.ts";

/** The buttons on messages about raids and about people who have to wait. */
export function createRaidFeature(raids: Raids, gate: Gate, ruleBook: RuleBook): Feature {
  async function load(id: string, serverId: string): Promise<Raid> {
    const raid = await raids.load(id);
    if (raid?.serverId === serverId) return raid;
    throw new Refusal("I can't find that raid.");
  }

  const changes = (id: string, change: (actor: Actor, id: string) => Promise<void>): Component => ({
    id,
    async execute(interaction, raidId = "") {
      const { member, guildId } = interaction;
      await save(
        interaction,
        () => change(actorOf(member), raidId),
        async () => raidPanel(await load(raidId, guildId), await ruleBook.current(guildId)),
      );
    },
  });

  return {
    components: [
      changes("raid.pause", (actor, id) => raids.pause(actor, id)),
      changes("raid.open", (actor, id) => raids.open(actor, id)),
      changes("raid.dismiss", (actor, id) => raids.dismiss(actor, id)),
      {
        id: "raid.ask",
        async execute(interaction, raidId = "") {
          await answerAside(interaction, async () => {
            const { member, guild } = interaction;
            if (!guild.members.me?.permissions.has(PermissionFlagsBits.KickMembers)) {
              throw new Refusal("My role needs Kick Members for that, in Server Settings, Roles.");
            }
            return confirmClearPanel(await raids.find(actorOf(member), raidId));
          });
        },
      },
      {
        id: "raid.clear",
        async execute(interaction, raidId = "") {
          await answer(interaction, async () => {
            await raids.clear(actorOf(interaction.member), raidId);
            return "They are being kicked, one after the other. `/moderation history` shows the case of each.";
          });
        },
      },
      {
        id: "gate.letIn",
        async execute(interaction, memberId = "") {
          await answer(interaction, async () => {
            await gate.letIn(actorOf(interaction.member), memberId);
            return `<@${interaction.member.id}> let <@${memberId}> in.`;
          });
        },
      },
    ],
  };
}
