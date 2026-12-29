import type { Actor } from "../../../platform/access/actor.ts";
import { Refusal } from "../../../platform/access/refusal.ts";
import { describeSanction, requirePoints } from "../domain/cases.ts";
import type { Step } from "../domain/escalation.ts";
import type { Dependencies } from "./dependencies.ts";

const MAX_STEPS = 10;

export type SentinelSettings = ReturnType<typeof createSentinelSettings>;
export type SettingsView = Awaited<ReturnType<SentinelSettings["view"]>>;

export const describeStep = (step: Step) =>
  `${step.points} points in ${step.days} days: ${describeSanction(step)}`;

export function createSentinelSettings({ client, access, audit }: Dependencies) {
  const steps = (serverId: string) =>
    client.orm.sentinel.EscalationStep.where({ serverId })
      .orderBy((step) => step.points.asc())
      .all();

  /** Where cases and appeals go. Nothing when nobody chose a channel. */
  async function channel(serverId: string): Promise<string | null> {
    return (await client.orm.sentinel.Settings.first({ serverId }))?.channelId ?? null;
  }

  return {
    steps,
    channel,

    /** From when on Sentinel looks after a server. The first question decides that. */
    async since(serverId: string): Promise<Date> {
      await client.orm.platform.Server.upsert({
        create: { id: serverId },
        update: { id: serverId },
      });
      const settings = await client.orm.sentinel.Settings.upsert({
        create: { serverId },
        update: { serverId },
      });
      return settings.createdAt;
    },

    async view(actor: Actor) {
      await access.demand(actor, "settings.manage");
      const { serverId } = actor;
      return { channelId: await channel(serverId), steps: await steps(serverId) };
    },

    async setChannel(actor: Actor, channelId: string | null): Promise<void> {
      await access.demand(actor, "settings.manage");
      const { serverId } = actor;
      const before = await channel(serverId);
      await audit.change(actor, async (tx, record) => {
        await tx.orm.sentinel.Settings.upsert({
          create: { serverId, channelId },
          update: { channelId },
        });
        const summary = channelId
          ? `chose <#${channelId}> for cases and appeals`
          : "stopped posting cases and appeals";
        record({ action: "settings.moderation", summary, before, after: channelId });
      });
    },

    async addStep(actor: Actor, step: Step): Promise<void> {
      await access.demand(actor, "settings.manage");
      const { days, kind, minutes } = step;
      const points = requirePoints(step.points);
      if (!(Number.isInteger(days) && days >= 1 && days <= 365)) {
        throw new Refusal("Days go from 1 to 365.");
      }
      const { serverId } = actor;
      if ((await steps(serverId)).length >= MAX_STEPS) {
        throw new Refusal(`There can be ${MAX_STEPS} steps. Remove one first.`);
      }
      await audit.change(actor, async (tx, record) => {
        const saved = tx.orm.sentinel.EscalationStep;
        const before = await saved.first({ serverId, points });
        await saved.where({ serverId, points }).deleteAll();
        await saved.create({ serverId, points, days, kind, minutes });
        record({
          action: "settings.step",
          summary: `set a step: ${describeStep(step)}`,
          before: before && describeStep(before),
          after: describeStep(step),
        });
      });
    },

    async removeStep(actor: Actor, id: string): Promise<void> {
      await access.demand(actor, "settings.manage");
      await audit.change(actor, async (tx, record) => {
        const step = tx.orm.sentinel.EscalationStep.where({ id, serverId: actor.serverId });
        const before = await step.first();
        if (!before) return;
        await step.deleteAll();
        const summary = `removed a step: ${describeStep(before)}`;
        record({ action: "settings.step", summary, before: describeStep(before), after: null });
      });
    },
  };
}
