import type { Access } from "../../../platform/access/createAccess.ts";
import type { Actor } from "../../../platform/access/actor.ts";
import { Refusal } from "../../../platform/access/refusal.ts";
import type { AuditLog } from "../../../platform/audit/createAuditLog.ts";
import type { DatabaseClient, Transaction } from "../../../platform/database/createDatabase.ts";
import type { JobQueue } from "../../../platform/jobs/createJobQueue.ts";
import { amount } from "../../../platform/words.ts";
import { rules } from "../domain/rules.ts";
import type { Newcomer, Raids } from "./createRaids.ts";
import type { RuleActions } from "./createRuleActions.ts";
import type { RuleBook } from "./createRuleBook.ts";
import type { Guard } from "./guard.ts";
import { release, showYoung } from "./jobs.ts";

const DAY_MS = 24 * 60 * 60_000;
/** Staff hear about the same person once in this time, however often they join again. */
const ONCE_IN_MS = 10 * 60_000;

export type Gate = ReturnType<typeof createGate>;

interface GateOptions {
  readonly client: DatabaseClient;
  readonly queue: JobQueue;
  readonly access: Access;
  readonly audit: AuditLog;
  readonly guard: Guard;
  readonly ruleBook: RuleBook;
  readonly raids: Raids;
  readonly actions: RuleActions;
}

/** Looks at everyone who joins. */
export function createGate(options: GateOptions) {
  const { client, queue, access, audit, guard, ruleBook, raids, actions } = options;
  const { name } = rules.gate;

  /** Without a date, they don't have to wait, because the rule only watches. */
  async function tellStaff(
    database: DatabaseClient | Transaction,
    { serverId, userId: memberId }: Newcomer,
    why: string,
    until: Date | null,
  ): Promise<void> {
    const what = until ? "held" : "seen";
    const time = Math.floor(Date.now() / ONCE_IN_MS);
    const dedupeKey = `young:${what}:${serverId}:${memberId}:${time}`;
    await queue.enqueue(database, showYoung, { serverId, memberId, why, until }, { dedupeKey });
  }

  /** They wait with the holding role until then. */
  async function hold(newcomer: Newcomer, roleId: string, why: string, until: Date): Promise<void> {
    const { serverId, userId: memberId, joinedAt } = newcomer;
    // The same for as long as they stay, so a restart doesn't undo it when staff let them in.
    const dedupeKey = `held:${serverId}:${memberId}:${joinedAt.getTime()}`;
    if ((await queue.known([dedupeKey])).has(dedupeKey)) return;
    await guard.giveRole(serverId, memberId, roleId, `${name}: ${why}`);
    await audit.change(guard.self(serverId), async (tx, record) => {
      const held = { serverId, memberId, roleId };
      if (!(await queue.enqueue(tx, release, held, { runAt: until, dedupeKey }))) return;
      await tellStaff(tx, newcomer, why, until);
      const summary = `gave <@${memberId}> the holding role, because ${why}`;
      record({ action: "gate.hold", summary, before: null, after: roleId, quiet: true });
    });
  }

  /** What the rule about young accounts says about someone. Safe to run twice. */
  async function checkAge(newcomer: Newcomer): Promise<void> {
    const { serverId, userId: memberId, accountSince, joinedAt } = newcomer;
    const { rules: set, holdingRoleId } = await ruleBook.current(serverId);
    const { mode, settings } = set.gate;
    const until = new Date(accountSince.getTime() + settings.days * DAY_MS);
    if (mode === "off" || joinedAt >= until) return;
    const someone = { serverId, userId: memberId, roleIds: [], ownsServer: false };
    if (await access.can(someone, "rules.skip")) return;

    const age = Math.floor((joinedAt.getTime() - accountSince.getTime()) / DAY_MS);
    const why = `the account is ${age === 0 ? "new" : `${amount(age, "day")} old`}`;
    if (mode === "watch") {
      await tellStaff(client, newcomer, why, null);
      return;
    }
    const problems: string[] = [];
    if (settings.kick) {
      const reason = `Your account has to be ${amount(settings.days, "day")} old. You can join again later.`;
      const kick = { kind: "kick", minutes: null, memberId, reason } as const;
      problems.push(...(await actions.punish(serverId, "gate", kick)));
    } else if (holdingRoleId) {
      problems.push(...(await actions.attempt(hold(newcomer, holdingRoleId, why, until))));
    }
    if (problems.length > 0) {
      const words = `**${name}:** <@${memberId}> joined, and ${why}. I couldn't do anything about it. ${problems.join(" ")}`;
      await actions.tell(serverId, `gate:${memberId}:problem`, words);
    }
  }

  return {
    checkAge,

    async joined(newcomer: Newcomer): Promise<void> {
      const { serverId } = newcomer;
      const { rules: set, holdingRoleId } = await ruleBook.current(serverId);
      const { mode } = set.raid;
      const raiders = mode === "off" ? [] : await raids.joined(newcomer, set.raid);
      if (raiders.length === 0 || mode !== "enforce" || !holdingRoleId) {
        await checkAge(newcomer);
        return;
      }
      // During a raid, everyone waits, however old their account is. Staff decide what happens then.
      const problems = await Promise.all(
        raiders.map((memberId) =>
          actions.attempt(
            guard.giveRole(serverId, memberId, holdingRoleId, "Joined during a raid"),
          ),
        ),
      );
      const [problem] = problems.flat();
      if (!problem) return;
      const words = `I can't give the holding role to the people who join during this raid. ${problem}`;
      await actions.tell(serverId, "raid:problem", words);
    },

    async letIn(actor: Actor, memberId: string): Promise<void> {
      await access.demand(actor, "members.moderate");
      const { serverId } = actor;
      const { holdingRoleId } = await ruleBook.current(serverId);
      if (!holdingRoleId) throw new Refusal("There is no holding role anymore.");
      await guard.takeRole(serverId, memberId, holdingRoleId, "Let in by staff");
      await audit.change(actor, (_, record) => {
        const summary = `let <@${memberId}> in`;
        record({ action: "gate.release", summary, before: holdingRoleId, after: null });
        return Promise.resolve();
      });
    },
  };
}
