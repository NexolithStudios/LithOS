import type { Access } from "../../../platform/access/createAccess.ts";
import type { Actor } from "../../../platform/access/actor.ts";
import { Refusal } from "../../../platform/access/refusal.ts";
import type { AuditLog } from "../../../platform/audit/createAuditLog.ts";
import type { DatabaseClient, Transaction } from "../../../platform/database/createDatabase.ts";
import type { JobQueue } from "../../../platform/jobs/createJobQueue.ts";
import { amount } from "../../../platform/words.ts";
import type { Rule } from "../domain/rules.ts";
import type { RuleActions } from "./createRuleActions.ts";
import type { RuleBook } from "./createRuleBook.ts";
import type { Guard } from "./guard.ts";
import { followRaid, kickRaider, release, startRaid } from "./jobs.ts";

const HOUR_MS = 60 * 60_000;
/** A raid is over when nobody joined for this long. */
const CALM_MS = 10 * 60_000;

export interface Newcomer {
  readonly serverId: string;
  readonly userId: string;
  /** When they made their account. */
  readonly accountSince: Date;
  readonly joinedAt: Date;
}

export type Raids = ReturnType<typeof createRaids>;
export type Raid = NonNullable<Awaited<ReturnType<Raids["load"]>>>;

interface RaidOptions {
  readonly client: DatabaseClient;
  readonly queue: JobQueue;
  readonly access: Access;
  readonly audit: AuditLog;
  readonly guard: Guard;
  readonly ruleBook: RuleBook;
  readonly actions: RuleActions;
}

/** Notices when many people join at once, and does what staff decide about them. */
export function createRaids(options: RaidOptions) {
  const { client, queue, access, audit, guard, ruleBook, actions } = options;
  /** Who joined just now, by server. Kept in memory, so a restart forgets it. */
  const lately = new Map<string, readonly Newcomer[]>();

  const load = (id: string) =>
    client.orm.sentinel.Raid.where({ id })
      .include("joins", (joins) => joins.orderBy((join) => join.joinedAt.asc()))
      .first();

  const latest = (database: DatabaseClient | Transaction, serverId: string) =>
    database.orm.sentinel.Raid.where({ serverId })
      .orderBy((raid) => raid.id.desc())
      .first();

  async function pauseInvites(actor: Actor, raidId: string, hours: number | null): Promise<void> {
    const pausedUntil = hours === null ? null : new Date(Date.now() + hours * HOUR_MS);
    await guard.pauseInvites(actor.serverId, pausedUntil);
    await audit.change(actor, async (tx, record) => {
      await tx.orm.sentinel.Raid.where({ id: raidId }).updateFirst({ pausedUntil });
      if (pausedUntil) await queue.enqueue(tx, followRaid, { raidId }, { runAt: pausedUntil });
      const summary = hours
        ? `paused the invites for ${amount(hours, "hour")}`
        : "opened the invites again";
      const after = pausedUntil?.toISOString() ?? null;
      record({ action: "raid.invites", summary, before: null, after });
    });
  }

  /** Finds a raid that staff can still do something about. */
  async function find(actor: Actor, id: string): Promise<Raid> {
    await access.demand(actor, "members.moderate");
    const raid = await load(id);
    if (raid?.serverId !== actor.serverId) throw new Refusal("I can't find that raid.");
    if (raid.status === "dismissed" || raid.status === "cleared") {
      throw new Refusal("Someone already decided about this.");
    }
    return raid;
  }

  /** Saves what staff decided, and gives everyone who joined a job of their own. */
  async function decide(
    actor: Actor,
    { id, joins, endedAt }: Raid,
    status: "dismissed" | "cleared",
    summary: string,
    each: (tx: Transaction, memberId: string) => Promise<unknown>,
  ): Promise<void> {
    await audit.change(actor, async (tx, record) => {
      const undecided = tx.orm.sentinel.Raid.where({ id }).where((raid) =>
        raid.status.in(["open", "over"]),
      );
      const values = { status, decidedById: actor.userId, endedAt: endedAt ?? new Date() };
      if (!(await undecided.updateFirst(values))) {
        throw new Refusal("Someone already decided about this.");
      }
      for (const { memberId } of joins) await each(tx, memberId);
      await queue.enqueue(tx, followRaid, { raidId: id });
      record({ action: `raid.${status}`, summary, before: "open", after: status });
    });
  }

  return {
    load,
    find,

    /** Returns everyone who belongs to a raid because of this, which is mostly nobody. */
    async joined(newcomer: Newcomer, { settings }: Rule<"raid">): Promise<string[]> {
      const { serverId, userId, joinedAt } = newcomer;
      const since = joinedAt.getTime() - settings.seconds * 1_000;
      // Whoever leaves and joins again and again is still one person.
      const others = (lately.get(serverId) ?? []).filter(
        (someone) => someone.userId !== userId && someone.joinedAt.getTime() > since,
      );
      const recent = [...others, newcomer];
      lately.set(serverId, recent);
      const many = recent.length >= settings.joins;
      if (!many && (await latest(client, serverId))?.status !== "open") return [];

      const raiders = await audit.change(guard.self(serverId), async (tx, record) => {
        const known = await latest(tx, serverId);
        const goesOn = known?.status === "open";
        const falseAlarm =
          known?.status === "dismissed" && Date.now() - (known.endedAt?.getTime() ?? 0) < HOUR_MS;
        if (!goesOn && (falseAlarm || !many)) return [];

        const people = goesOn ? [newcomer] : recent;
        const startedAt = people[0]?.joinedAt ?? joinedAt;
        const { id } = goesOn ? known : await tx.orm.sentinel.Raid.create({ serverId, startedAt });
        await tx.orm.sentinel.RaidJoin.createAndCount(
          people.map((someone) => ({
            raidId: id,
            memberId: someone.userId,
            joinedAt: someone.joinedAt,
          })),
          { onConflict: "skip", conflictOn: ["raidId", "memberId"] },
        );
        if (!goesOn) {
          const summary = `noticed that ${people.length} people joined within ${settings.seconds} seconds`;
          record({ action: "raid.start", summary, before: null, after: people.length });
          await queue.enqueue(tx, startRaid, { raidId: id });
        }
        return people.map((someone) => someone.userId);
      });
      // Whoever belongs to this raid doesn't count towards the next one.
      if (raiders.length > 0) lately.delete(serverId);
      return raiders;
    },

    /** Pauses the invites, if the rule is enforced. Safe to run twice. */
    async start(id: string): Promise<void> {
      const raid = await load(id);
      if (raid?.status !== "open") return;
      const { serverId } = raid;
      const { mode, settings } = (await ruleBook.current(serverId)).rules.raid;
      if (mode !== "enforce") return;
      const [problem] = await actions.attempt(
        pauseInvites(guard.self(serverId), id, settings.hours),
      );
      if (!problem) return;
      await actions.tell(serverId, "raid:invites", `I can't pause the invites. ${problem}`);
    },

    /** Ends a raid when it has been calm for a while. Says whether it still goes on. */
    async follow(id: string): Promise<boolean> {
      const raid = await load(id);
      if (raid?.status !== "open") return false;
      const last = raid.joins.at(-1)?.joinedAt ?? raid.startedAt;
      if (Date.now() - last.getTime() < CALM_MS) return true;
      await audit.change(guard.self(raid.serverId), async (tx, record) => {
        const open = tx.orm.sentinel.Raid.where({ id, status: "open" });
        await open.updateFirst({ status: "over", endedAt: last });
        const summary = `saw the raid end. ${amount(raid.joins.length, "account")} joined`;
        record({ action: "raid.end", summary, before: "open", after: "over" });
      });
      return false;
    },

    async pause(actor: Actor, id: string): Promise<void> {
      await find(actor, id);
      const { hours } = (await ruleBook.current(actor.serverId)).rules.raid.settings;
      await pauseInvites(actor, id, hours);
    },

    async open(actor: Actor, id: string): Promise<void> {
      await access.demand(actor, "members.moderate");
      const raid = await load(id);
      if (raid?.serverId !== actor.serverId) throw new Refusal("I can't find that raid.");
      await pauseInvites(actor, id, null);
    },

    /** It was only a busy day: everyone who joined may stay, and the invites work again. */
    async dismiss(actor: Actor, id: string): Promise<void> {
      const raid = await find(actor, id);
      const { serverId } = actor;
      const { holdingRoleId: roleId } = await ruleBook.current(serverId);
      if (raid.pausedUntil && raid.pausedUntil > new Date()) await pauseInvites(actor, id, null);
      const summary = `called it a false alarm. ${amount(raid.joins.length, "account")} can stay`;
      await decide(actor, raid, "dismissed", summary, async (tx, memberId) => {
        if (roleId) await queue.enqueue(tx, release, { serverId, memberId, roleId });
      });
    },

    /** Kicks everyone who joined. Each of them gets a case. */
    async clear(actor: Actor, id: string): Promise<void> {
      await access.demand(actor, "members.remove");
      const raid = await find(actor, id);
      const summary = `had everyone kicked who joined during the raid: ${amount(raid.joins.length, "account")}`;
      const by = { ...actor, roleIds: [...actor.roleIds] };
      await decide(actor, raid, "cleared", summary, (tx, memberId) =>
        queue.enqueue(tx, kickRaider, { memberId, actor: by }),
      );
    },
  };
}
