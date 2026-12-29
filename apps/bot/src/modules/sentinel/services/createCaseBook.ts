import { and } from "@prisma/orm-postgres/orm-client";
import type { DatabaseClient, Transaction } from "../../../platform/database/createDatabase.ts";
import type { JobQueue } from "../../../platform/jobs/createJobQueue.ts";
import type { CaseKind, CaseSource, Evidence } from "../domain/cases.ts";
import type { RuleKind } from "../domain/rules.ts";
import { endCase, showCase } from "./jobs.ts";

/** What members wrote is only kept for as long as someone may still need to look at it. */
const KEEP_EVIDENCE_MS = 90 * 24 * 60 * 60_000;
/** Two bots overlap for a moment whenever a new version starts, and both see the same message. */
const SAME_MOMENT_MS = 5_000;

/** Someone else, or the other bot, was faster. There is nothing left to do. */
export class AlreadyHandled extends Error {
  override readonly name = "AlreadyHandled";
}

export interface NewCase {
  readonly serverId: string;
  readonly kind: CaseKind;
  readonly source: CaseSource;
  /** The rule that found it, when a rule did. */
  readonly rule?: RuleKind | null;
  readonly memberId: string;
  readonly memberName: string;
  /** Nobody when it isn't known who it was. */
  readonly moderatorId: string | null;
  readonly reason: string;
  readonly points?: number;
  readonly expiresAt?: Date | null;
  readonly evidence?: Evidence | null;
  readonly createdAt?: Date;
}

/** One line in the history of a case. */
export interface Note {
  /** Nobody when the bot did it by itself. */
  readonly actorId: string | null;
  /** Completes a sentence that starts with a name: "Ada ...". */
  readonly summary: string;
  readonly before?: string | null;
  readonly after?: string | null;
  /** Discord's own record, for what was done by hand. */
  readonly entryId?: string;
  readonly createdAt?: Date;
}

interface OpenCase {
  readonly id: string;
  readonly serverId: string;
  readonly number: number;
  readonly kind: CaseKind;
  readonly memberId: string;
  readonly expiresAt: Date | null;
}

export type CaseBook = ReturnType<typeof createCaseBook>;
export type Case = NonNullable<Awaited<ReturnType<CaseBook["load"]>>>;

/** Keeps the records. Who may do what, and what happens in Discord, is decided elsewhere. */
export function createCaseBook(client: DatabaseClient, queue: JobQueue) {
  /** Cases with everything that their cards show. */
  const detailed = () =>
    client.orm.sentinel.Case.include("events", (events) =>
      events.orderBy((event) => event.id.asc()),
    ).include("appeal");

  /** Must run inside `audit.change`. That locks the server, so no number is given out twice. */
  async function open(tx: Transaction, values: NewCase, opening: Note) {
    const { serverId, memberId, rule } = values;
    if (rule) {
      const since = new Date(Date.now() - SAME_MOMENT_MS);
      const same = tx.orm.sentinel.Case.where({ serverId, memberId, rule });
      if (await same.where((found) => found.createdAt.gt(since)).first()) {
        throw new AlreadyHandled("There already is a case about this");
      }
    }
    const last = await tx.orm.sentinel.Case.where({ serverId })
      .orderBy((found) => found.number.desc())
      .first();
    const number = (last?.number ?? 0) + 1;
    const saved = await tx.orm.sentinel.Case.create({ ...values, number });
    await tx.orm.sentinel.CaseEvent.create({ caseId: saved.id, ...opening });
    return saved;
  }

  async function note(tx: Transaction, caseId: string, line: Note): Promise<void> {
    await tx.orm.sentinel.CaseEvent.create({ caseId, ...line });
    await queue.enqueue(tx, showCase, { caseId });
  }

  async function close(
    tx: Transaction,
    caseId: string,
    status: "done" | "revoked",
    line: Note,
  ): Promise<void> {
    const closedAt = new Date();
    await tx.orm.sentinel.Case.where({ id: caseId }).updateFirst({ status, closedAt });
    // Taking a case back is also the answer to an appeal that is still waiting.
    if (status === "revoked") {
      await tx.orm.sentinel.Appeal.where({ caseId, status: "waiting" }).updateFirst({
        status: "accepted",
        reviewerId: line.actorId,
        answer: line.after ?? null,
        decidedAt: closedAt,
      });
    }
    await note(tx, caseId, line);
  }

  /** Saves that it was done. An earlier ban or timeout of the same member ends with that. */
  async function settle(tx: Transaction, opened: OpenCase, told: boolean): Promise<void> {
    const { id, serverId, memberId, kind, number, expiresAt } = opened;
    const cases = tx.orm.sentinel.Case;
    if (kind === "warning" || kind === "kick") {
      await cases.where({ id }).updateFirst({ status: "done", told, closedAt: new Date() });
    } else {
      const same = { serverId, memberId, kind, status: "active" } as const;
      for (const earlier of await cases.where(same).all()) {
        const summary = `replaced it with case ${number}`;
        await close(tx, earlier.id, "done", { actorId: null, summary });
      }
      await cases.where({ id }).updateFirst({ status: "active", told });
    }
    if (expiresAt) await queue.enqueue(tx, endCase, { caseId: id }, { runAt: expiresAt });
    await queue.enqueue(tx, showCase, { caseId: id });
  }

  return {
    open,
    note,
    close,
    settle,

    /** Opens a case for something that the bot only finds out about when it is already over. */
    async adopt(tx: Transaction, values: Omit<NewCase, "source" | "moderatorId">) {
      const unknown = { source: "discord", moderatorId: null } as const;
      const opening = { actorId: null, summary: "found this in Discord" };
      const found = await open(tx, { ...values, ...unknown }, opening);
      await settle(tx, found, false);
      return found;
    },

    load: (id: string) => detailed().first({ id }),

    byNumber: (serverId: string, number: number) => detailed().first({ serverId, number }),

    /** Newest first. */
    ofMember: (serverId: string, memberId: string) =>
      detailed()
        .where({ serverId, memberId })
        .orderBy((found) => found.number.desc())
        .all(),

    /** Bans that count right now, newest first. */
    activeBans: (serverId: string) =>
      client.orm.sentinel.Case.where({ serverId, kind: "ban", status: "active" })
        .orderBy((found) => found.number.desc())
        .all(),

    /** Deletes the messages in cases that were closed long ago. The cases themselves stay. */
    async forgetEvidence(): Promise<void> {
      const before = new Date(Date.now() - KEEP_EVIDENCE_MS);
      const old = await client.orm.sentinel.Case.where((found) =>
        and(found.evidence.isNotNull(), found.closedAt.lt(before)),
      ).all();
      for (const { id } of old) {
        await client.transaction(async (tx) => {
          await tx.orm.sentinel.Case.where({ id }).updateFirst({ evidence: null });
          await queue.enqueue(tx, showCase, { caseId: id });
        });
      }
    },
  };
}
