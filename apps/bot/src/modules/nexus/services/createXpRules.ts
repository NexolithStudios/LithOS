import type { Actor } from "../../../platform/access/actor.ts";
import type { DatabaseClient, Transaction } from "../../../platform/database/createDatabase.ts";
import { read } from "../../../platform/settings/answers.ts";
import { xpRules, type XpRules } from "../domain/rules.ts";
import type { Dependencies } from "./dependencies.ts";

/** How XP works in a server. */
export interface Setup extends XpRules {
  readonly channelId: string | null;
  readonly quietChannelIds: readonly string[];
}

interface Values {
  readonly rules?: XpRules;
  readonly channelId?: string | null;
  readonly quietChannelIds?: string[];
}

export type RuleBook = ReturnType<typeof createXpRules>;

export function createXpRules({ client, access, audit }: Dependencies) {
  async function load(
    serverId: string,
    database: DatabaseClient | Transaction = client,
  ): Promise<Setup> {
    const saved = await database.orm.nexus.Settings.first({ serverId });
    return {
      ...read(xpRules, saved?.rules ?? {}),
      channelId: saved?.channelId ?? null,
      quietChannelIds: saved?.quietChannelIds ?? [],
    };
  }

  async function change(
    actor: Actor,
    update: (before: Setup) => Values,
    summary: string,
  ): Promise<void> {
    await access.demand(actor, "settings.manage");
    const { serverId } = actor;
    await audit.change(actor, async (tx, record) => {
      const setup = await load(serverId, tx);
      const values = update(setup);
      const { channelId, quietChannelIds, ...rules } = setup;
      await tx.orm.nexus.Settings.upsert({
        create: { serverId, rules, ...values },
        update: values,
      });
      const before = { rules, channelId, quietChannelIds: [...quietChannelIds] };
      record({ action: "settings.xp", summary, before, after: { ...before, ...values } });
    });
  }

  return {
    load,

    async view(actor: Actor): Promise<Setup> {
      await access.demand(actor, "settings.manage");
      return load(actor.serverId);
    },

    /** `filledIn` is what someone sent with a form. Whatever isn't in it stays as it is. */
    async configure(actor: Actor, filledIn: Readonly<Record<string, unknown>>): Promise<void> {
      const update = (before: Setup) => ({ rules: read(xpRules, { ...before, ...filledIn }) });
      await change(actor, update, "changed what brings XP");
    },

    async setChannel(actor: Actor, channelId: string | null): Promise<void> {
      const summary = channelId
        ? `chose <#${channelId}> for messages about new levels`
        : "stopped messages about new levels";
      await change(actor, () => ({ channelId }), summary);
    },

    async setQuietChannels(actor: Actor, quietChannelIds: string[]): Promise<void> {
      const names = quietChannelIds.map((id) => `<#${id}>`).join(", ");
      const summary = `chose where messages bring no XP: ${names || "nowhere"}`;
      await change(actor, () => ({ quietChannelIds }), summary);
    },
  };
}
