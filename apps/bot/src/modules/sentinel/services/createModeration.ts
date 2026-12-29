import type { Actor } from "../../../platform/access/actor.ts";
import type { Permission } from "../../../platform/access/permissions.ts";
import { Refusal } from "../../../platform/access/refusal.ts";
import {
  caseKinds,
  requirePoints,
  requireReason,
  type CaseKind,
  type CaseSource,
  type Evidence,
  type Sanction,
} from "../domain/cases.ts";
import { stepReached } from "../domain/escalation.ts";
import { obstacle, rankProblem } from "../domain/rank.ts";
import type { RuleKind } from "../domain/rules.ts";
import type { Case } from "./createCaseBook.ts";
import type { SentinelSettings } from "./createSentinelSettings.ts";
import type { Dependencies } from "./dependencies.ts";

const MINUTE_MS = 60_000;
const USER_ID = /^\d{17,20}$/;

const NEEDS: Readonly<Record<CaseKind, Permission>> = {
  warning: "members.moderate",
  timeout: "members.moderate",
  kick: "members.remove",
  ban: "members.remove",
};

export interface Punishment extends Sanction {
  readonly memberId: string;
  readonly reason: string;
  /** How much it counts. Without this, 1 for a warning and nothing for everything else. */
  readonly points?: number | null;
  readonly evidence?: Evidence;
  /** For bans: how much of what they wrote goes too. */
  readonly deleteSeconds?: number | null;
  /** Leaves out the message to the member. */
  readonly silent?: boolean;
}

/** What came out of it. A warning can lead to more, when its points reach a step. */
export interface Outcome {
  readonly done: Case;
  readonly next?: Case;
  /** Why the step didn't happen. */
  readonly problem?: string;
}

export interface Purge {
  readonly channelId: string;
  readonly count: number;
  /** Everyone's messages when nobody is given. */
  readonly authorId: string | null;
  readonly reason: string;
}

export type Moderation = ReturnType<typeof createModeration>;

export function createModeration(dependencies: Dependencies, settings: SentinelSettings) {
  const { client, access, audit, book, enforcer } = dependencies;

  async function load(id: string): Promise<Case> {
    const found = await book.load(id);
    if (!found) throw new Error(`Case ${id} is gone`);
    return found;
  }

  /** Finds a case by its number or its ID. Only people who moderate can look at cases. */
  async function find(actor: Actor, reference: number | string): Promise<Case> {
    await access.demand(actor, "members.moderate");
    const found = await (typeof reference === "number"
      ? book.byNumber(actor.serverId, reference)
      : book.load(reference));
    if (found?.serverId === actor.serverId) return found;
    throw new Refusal("I can't find that case.");
  }

  /** Finds a case that the actor may change. Nobody can change what is about themselves. */
  async function findToChange(actor: Actor, reference: string): Promise<Case> {
    const found = await find(actor, reference);
    await access.demand(actor, NEEDS[found.kind]);
    if (found.status === "revoked") throw new Refusal("This case was already taken back.");
    const problem =
      found.memberId === actor.userId
        ? "This case is about you, so someone else has to do that."
        : rankProblem(await enforcer.examine(actor, found.memberId));
    if (problem) throw new Refusal(problem);
    return found;
  }

  /**
   * Saves the case first, so there is a trace even if the bot stops halfway. The member is told
   * before a ban, because Discord doesn't deliver messages to someone who shares no server.
   */
  async function act(
    actor: Actor,
    wanted: Punishment,
    source: CaseSource,
    rule: RuleKind | null = null,
  ): Promise<Case> {
    const { kind, minutes, memberId, evidence = null } = wanted;
    const { serverId, userId: moderatorId } = actor;
    const reason = requireReason(wanted.reason);
    const points = kind === "warning" ? requirePoints(wanted.points ?? 1) : (wanted.points ?? 0);
    if (kind === "timeout" && !minutes) throw new Refusal("A timeout needs an end.");
    const problem = obstacle(kind, await enforcer.examine(actor, memberId));
    if (problem) throw new Refusal(problem);

    const memberName = await enforcer.nameOf(memberId);
    const expiresAt = minutes ? new Date(Date.now() + minutes * MINUTE_MS) : null;
    const about = { serverId, kind, source, rule, memberId, memberName, moderatorId, reason };
    const { id } = await audit.change(actor, (tx) =>
      book.open(
        tx,
        { ...about, points, expiresAt, evidence },
        { actorId: moderatorId, summary: "opened the case" },
      ),
    );

    const opened = await load(id);
    const told = !wanted.silent && (await enforcer.tell(opened));
    try {
      await enforcer.carryOut(opened, wanted.deleteSeconds ?? 0);
    } catch (error) {
      if (told) await enforcer.untell(opened);
      await audit.change(actor, (tx) =>
        book.note(tx, id, { actorId: null, summary: "couldn't do it, because Discord refused" }),
      );
      throw error;
    }
    await audit.change(actor, async (tx, record) => {
      await book.settle(tx, opened, told);
      record({
        action: `case.${kind}`,
        summary: `${caseKinds[kind].did} <@${memberId}> (case ${opened.number}): ${reason}`,
        before: null,
        after: { case: opened.number, source, rule, until: expiresAt?.toISOString() ?? null },
      });
    });
    return load(id);
  }

  /** Does what the points of a new case lead to, if they reach a step. */
  async function escalate(
    actor: Actor,
    latest: Case,
    demand: (permission: Permission) => Promise<unknown>,
  ): Promise<Case | undefined> {
    const { serverId, memberId, number, expiresAt } = latest;
    // Going by number, two cases at the same moment can't both be the one that reaches a step.
    const earlier = (await book.ofMember(serverId, memberId)).filter(
      (found) => found.number < number && (found.status === "done" || found.status === "active"),
    );
    const step = stepReached(await settings.steps(serverId), earlier, latest);
    if (!step) return undefined;
    const { kind, minutes, points, days } = step;
    // A rule may have given them a longer timeout already.
    const end = Date.now() + (minutes ?? 0) * MINUTE_MS;
    if (kind === "timeout" && expiresAt && expiresAt.getTime() >= end) return undefined;
    await demand(NEEDS[kind]);
    const reason = `${points} points in ${days} days, with case ${number}`;
    return act(actor, { kind, minutes, memberId, reason }, "escalation");
  }

  /** What was done, and what follows from it. That is saved by now, so a problem can't undo it. */
  async function withNextStep(
    actor: Actor,
    done: Case,
    demand: (permission: Permission) => Promise<unknown>,
  ): Promise<Outcome> {
    if (done.points === 0) return { done };
    try {
      const next = await escalate(actor, done, demand);
      return next ? { done, next } : { done };
    } catch (error) {
      if (error instanceof Refusal) return { done, problem: error.message };
      throw error;
    }
  }

  async function revoke(actor: Actor, id: string, reason: string): Promise<void> {
    const found = await findToChange(actor, id);
    const after = requireReason(reason);
    if (found.status !== "done") await enforcer.undo(found, actor.userId, after);
    const { kind, number, memberId, status: before } = found;
    await audit.change(actor, async (tx, record) => {
      await book.close(tx, id, "revoked", {
        actorId: actor.userId,
        summary: "took it back",
        after,
      });
      const what = caseKinds[kind].name.toLowerCase();
      const summary = `took back the ${what} of <@${memberId}> (case ${number}): ${after}`;
      record({ action: "case.revoke", summary, before, after: "revoked" });
    });
  }

  return {
    find,
    findToChange,
    revoke,

    async punish(actor: Actor, wanted: Punishment): Promise<Outcome> {
      const demand = (permission: Permission) => access.demand(actor, permission);
      await demand(NEEDS[wanted.kind]);
      return withNextStep(actor, await act(actor, wanted, "command"), demand);
    },

    /**
     * What a rule does when it finds something. Nobody's permission is checked, because an
     * administrator decided this when setting the rule up.
     */
    async punishByRule(actor: Actor, rule: RuleKind, wanted: Punishment): Promise<Outcome> {
      const allowed = () => Promise.resolve();
      return withNextStep(actor, await act(actor, wanted, "rule", rule), allowed);
    },

    async history(actor: Actor, memberId: string): Promise<Case[]> {
      await access.demand(actor, "members.moderate");
      return book.ofMember(actor.serverId, memberId);
    },

    async activeBans(actor: Actor) {
      await access.demand(actor, "members.remove");
      return book.activeBans(actor.serverId);
    },

    /** Also ends bans that the bot doesn't know yet. They get a case first. */
    async unban(actor: Actor, memberId: string, reason: string): Promise<Case> {
      await access.demand(actor, "members.remove");
      if (!USER_ID.test(memberId)) {
        throw new Refusal("Pick someone from the list, or paste their user ID.");
      }
      const { serverId } = actor;
      const known = (await book.activeBans(serverId)).find((ban) => ban.memberId === memberId);
      let id = known?.id;
      if (!id) {
        const ban = await enforcer.findBan(serverId, memberId);
        if (!ban) throw new Refusal("They aren't banned here.");
        const memberName = await enforcer.nameOf(memberId);
        const about = { serverId, kind: "ban", memberId, memberName, ...ban } as const;
        ({ id } = await audit.change(actor, (tx) => book.adopt(tx, about)));
      }
      await revoke(actor, id, reason);
      return load(id);
    },

    async changeReason(actor: Actor, id: string, reason: string): Promise<void> {
      const { number, reason: before } = await findToChange(actor, id);
      const after = requireReason(reason);
      if (after === before) return;
      await audit.change(actor, async (tx, record) => {
        await tx.orm.sentinel.Case.where({ id }).updateFirst({ reason: after });
        const summary = "changed the reason";
        await book.note(tx, id, { actorId: actor.userId, summary, before, after });
        record({ action: "case.reason", summary: `${summary} of case ${number}`, before, after });
      });
    },

    /** Deletes the latest messages in a channel. It isn't about one member, so it has no case. */
    async purge(actor: Actor, { channelId, count, authorId, reason }: Purge): Promise<number> {
      await access.demand(actor, "members.moderate");
      const why = requireReason(reason);
      const deleted = await enforcer.purge(channelId, count, authorId);
      const whose = authorId ? ` from <@${authorId}>` : "";
      const summary = `cleaned up <#${channelId}>, messages deleted${whose}: ${deleted}. ${why}`;
      await audit.change(actor, (_, record) => {
        const after = { channelId, authorId, deleted };
        record({ action: "messages.purge", summary, before: null, after });
        return Promise.resolve();
      });
      return deleted;
    },

    /** For the job that runs when the time of a ban or a timeout is over. */
    async end(id: string): Promise<void> {
      const found = await book.load(id);
      if (found?.status !== "active") return;
      const summary = "ended it, because the time was over";
      if (found.kind === "ban") await enforcer.undo(found, null, "The time was over");
      await client.transaction((tx) => book.close(tx, id, "done", { actorId: null, summary }));
    },
  };
}
