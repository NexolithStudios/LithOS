import type { Actor } from "../../../platform/access/actor.ts";
import { Refusal } from "../../../platform/access/refusal.ts";
import { requireSite, type Sites } from "../domain/links.ts";
import {
  isFilter,
  readSettings,
  ruleKinds,
  ruleModes,
  rules,
  sanctionOf,
  splitList,
  type Rule,
  type RuleKind,
  type RuleMode,
} from "../domain/rules.ts";
import type { SentinelSettings } from "./createSentinelSettings.ts";
import type { Dependencies } from "./dependencies.ts";
import { createFilters } from "./createFilters.ts";
import type { Guard } from "./guard.ts";

/** Every message asks how the rules are set up, so the answer is kept for a moment. */
const KEEP_MS = 30_000;
const MAX_SITES = 200;

/** How the automatic rules of a server are set up. */
export interface Setup {
  readonly rules: { readonly [Kind in RuleKind]: Rule<Kind> };
  readonly sites: Sites;
  readonly holdingRoleId: string | null;
  readonly skippedChannelIds: readonly string[];
}

export type RuleBook = ReturnType<typeof createRuleBook>;

const describeSites = ({ blocked, allowed }: Sites) =>
  `blocked: ${blocked.join(", ") || "none"}; allowed: ${allowed.join(", ") || "none"}`;

export function createRuleBook(
  dependencies: Dependencies,
  guard: Guard,
  settings: SentinelSettings,
) {
  const { client, access, audit } = dependencies;
  const filters = createFilters(dependencies, guard, settings);
  const kept = new Map<string, { readonly until: number; readonly setup: Promise<Setup> }>();

  async function load(serverId: string): Promise<Setup> {
    const [saved, sites, general] = await Promise.all([
      client.orm.sentinel.Rule.where({ serverId }).all(),
      client.orm.sentinel.LinkRule.where({ serverId })
        .orderBy((entry) => entry.site.asc())
        .all(),
      client.orm.sentinel.Settings.first({ serverId }),
    ]);
    const entries = ruleKinds.map((kind) => {
      const row = saved.find((rule) => rule.kind === kind);
      return [
        kind,
        { mode: row?.mode ?? "off", settings: readSettings(kind, row?.settings ?? {}) },
      ];
    });
    const listed = (wanted: boolean) =>
      sites.filter(({ allowed }) => allowed === wanted).map(({ site }) => site);
    return {
      rules: Object.fromEntries(entries) as Setup["rules"],
      sites: { blocked: listed(false), allowed: listed(true) },
      holdingRoleId: general?.holdingRoleId ?? null,
      skippedChannelIds: general?.skippedChannelIds ?? [],
    };
  }

  /** A rule that can't work would only look like protection. */
  async function demandUsable(serverId: string, kind: RuleKind, changed: Setup): Promise<void> {
    if ((kind === "spam" || kind === "links") && !sanctionOf(changed.rules[kind].settings)) {
      throw new Refusal("Give at least 1 point or a timeout, so that there is a case about it.");
    }
    if (changed.rules[kind].mode === "off") return;
    if (!(await settings.channel(serverId))) {
      throw new Refusal(
        "Choose a channel under Moderation first. That's where I write down what the rules find.",
      );
    }
    const { words, gate } = changed.rules;
    if (kind === "words" && words.settings.words.length === 0) {
      throw new Refusal("Add some words first.");
    }
    if (kind === "gate" && !gate.settings.kick && !changed.holdingRoleId) {
      throw new Refusal("Choose a holding role first. That's on the page before this one.");
    }
  }

  async function change<Kind extends RuleKind>(
    actor: Actor,
    kind: Kind,
    update: (rule: Rule<Kind>) => Rule<Kind>,
    summary: string,
  ): Promise<void> {
    await access.demand(actor, "settings.manage");
    const { serverId } = actor;
    const setup = await load(serverId);
    const before: Rule<Kind> = setup.rules[kind];
    const after = update(before);
    await demandUsable(serverId, kind, { ...setup, rules: { ...setup.rules, [kind]: after } });
    const discordRuleId = await filters.apply(serverId, kind, after, setup.skippedChannelIds);
    await audit.change(actor, async (tx, record) => {
      const values = { ...after, discordRuleId };
      await tx.orm.sentinel.Rule.upsert({
        create: { serverId, kind, ...values },
        update: values,
        conflictOn: ["serverId", "kind"],
      });
      record({ action: `rules.${kind}`, summary, before: { ...before }, after: { ...after } });
    });
    kept.delete(serverId);
  }

  /** Brings all filters of a server in line with what is saved. Safe to run at any time. */
  async function applyAll(serverId: string): Promise<void> {
    const saved = await client.orm.sentinel.Rule.where({ serverId }).all();
    const setup = await load(serverId);
    for (const { id, kind, discordRuleId: known } of saved) {
      if (!isFilter(kind)) continue;
      const rule = setup.rules[kind];
      const discordRuleId = await filters.apply(serverId, kind, rule, setup.skippedChannelIds);
      if (discordRuleId !== known) {
        await client.orm.sentinel.Rule.where({ id }).updateFirst({ discordRuleId });
      }
    }
  }

  return {
    applyAll,

    /** Every server where Discord's AutoMod carries out a rule. */
    async filteredServers(): Promise<string[]> {
      const saved = await client.orm.sentinel.Rule.all();
      return [...new Set(saved.filter(({ kind }) => isFilter(kind)).map((rule) => rule.serverId))];
    },

    /** The channel for staff can't go away while a rule writes there. */
    async demandAllOff(serverId: string): Promise<void> {
      const { rules: set } = await load(serverId);
      if (ruleKinds.every((kind) => set[kind].mode === "off")) return;
      throw new Refusal(
        "The rules under Protection write there. Choose another channel, or switch them off first.",
      );
    },

    current(serverId: string): Promise<Setup> {
      const known = kept.get(serverId);
      if (known && known.until > Date.now()) return known.setup;
      const setup = load(serverId).catch((error: unknown) => {
        // While the database can't be reached, what was known before still counts.
        if (known) return known.setup;
        kept.delete(serverId);
        throw error;
      });
      kept.set(serverId, { until: Date.now() + KEEP_MS, setup });
      return setup;
    },

    async view(actor: Actor): Promise<Setup> {
      await access.demand(actor, "settings.manage");
      return load(actor.serverId);
    },

    /** Which rule a rule in Discord's AutoMod belongs to. Nothing for those that people made. */
    async kindOf(discordRuleId: string): Promise<RuleKind | undefined> {
      return (await client.orm.sentinel.Rule.first({ discordRuleId }))?.kind;
    },

    async setMode(actor: Actor, kind: RuleKind, mode: RuleMode): Promise<void> {
      const summary = `set the rule “${rules[kind].name}” to “${ruleModes[mode]}”`;
      await change(actor, kind, (rule) => ({ ...rule, mode }), summary);
    },

    /** `filledIn` is what someone sent with a form. */
    async configure(actor: Actor, kind: RuleKind, filledIn: unknown): Promise<void> {
      const chosen = readSettings(kind, filledIn);
      const summary = `changed the rule “${rules[kind].name}”`;
      await change(actor, kind, ({ mode }) => ({ mode, settings: chosen }), summary);
    },

    async setSites(actor: Actor, blocked: string, allowed: string): Promise<void> {
      await access.demand(actor, "settings.manage");
      const { serverId } = actor;
      const read = (list: string) => [...new Set(splitList(list).map(requireSite))].toSorted();
      const after = { blocked: read(blocked), allowed: read(allowed) };
      const both = after.blocked.find((site) => after.allowed.includes(site));
      if (both) throw new Refusal(`${both} is in both lists.`);
      if (after.blocked.length + after.allowed.length > MAX_SITES) {
        throw new Refusal(`There can be ${MAX_SITES} sites in total.`);
      }
      const { sites: before } = await load(serverId);
      await audit.change(actor, async (tx, record) => {
        const saved = tx.orm.sentinel.LinkRule;
        await saved.where({ serverId }).deleteAll();
        for (const site of after.blocked) await saved.create({ serverId, site, allowed: false });
        for (const site of after.allowed) await saved.create({ serverId, site, allowed: true });
        record({
          action: "rules.sites",
          summary: "changed the lists of blocked and allowed sites",
          before: describeSites(before),
          after: describeSites(after),
        });
      });
      kept.delete(serverId);
    },

    async setHoldingRole(actor: Actor, holdingRoleId: string | null): Promise<void> {
      await access.demand(actor, "settings.manage");
      const { serverId } = actor;
      const { holdingRoleId: before, rules: known } = await load(serverId);
      if (!holdingRoleId && known.gate.mode !== "off" && !known.gate.settings.kick) {
        throw new Refusal(`The rule “${rules.gate.name}” needs this role. Switch it off first.`);
      }
      await audit.change(actor, async (tx, record) => {
        await tx.orm.sentinel.Settings.upsert({
          create: { serverId, holdingRoleId },
          update: { holdingRoleId },
        });
        const summary = holdingRoleId
          ? `chose <@&${holdingRoleId}> as the holding role`
          : "removed the holding role";
        record({ action: "rules.holdingRole", summary, before, after: holdingRoleId });
      });
      kept.delete(serverId);
    },

    async setSkippedChannels(actor: Actor, channelIds: readonly string[]): Promise<void> {
      await access.demand(actor, "settings.manage");
      const { serverId } = actor;
      const { skippedChannelIds: before } = await load(serverId);
      const skippedChannelIds = [...channelIds];
      await audit.change(actor, async (tx, record) => {
        await tx.orm.sentinel.Settings.upsert({
          create: { serverId, skippedChannelIds },
          update: { skippedChannelIds },
        });
        const names = skippedChannelIds.map((id) => `<#${id}>`).join(", ");
        const summary = `chose where the rules don't apply: ${names || "nowhere"}`;
        record({
          action: "rules.channels",
          summary,
          before: [...before],
          after: skippedChannelIds,
        });
      });
      kept.delete(serverId);
      await applyAll(serverId);
    },
  };
}
