import type { DatabaseClient, Transaction } from "../../../platform/database/createDatabase.ts";
import type { ReportKind, ReportStatus } from "../domain/labels.ts";
import type { CardKind, WorkReference } from "./cards.ts";

/** What someone can get credit for. */
export type CreditKind = "report" | "fix" | "idea" | "task" | "feedback";

/** Who gets credit for a piece of work, the way it is now. */
interface Work {
  readonly project: { readonly id: string; readonly serverId: string };
  readonly credits: readonly { readonly userId: string; readonly kind: CreditKind }[];
}

type Read = (tx: Transaction, id: string) => Promise<Work | undefined>;

export type Credits = ReturnType<typeof createCredits>;

/** A report counts when the team accepts it, and once more when it is dealt with. */
function creditsFor(kind: ReportKind, status: ReportStatus): CreditKind[] {
  if (status === "accepted") return ["report"];
  if (status === "done") return ["report", kind === "bug" ? "fix" : "idea"];
  return [];
}

const readers: Partial<Record<CardKind, Read>> = {
  async report(tx, id) {
    const { Report } = tx.orm.core;
    await Report.where({ id }).forNoKeyUpdate().first();
    const report = await Report.include("project").first({ id });
    if (!report) return undefined;
    const { project, reporterId: userId } = report;
    const kinds = creditsFor(report.kind, report.status);
    return { project, credits: kinds.map((kind) => ({ userId, kind })) };
  },

  async task(tx, id) {
    const { Task } = tx.orm.core;
    await Task.where({ id }).forNoKeyUpdate().first();
    const task = await Task.include("project").include("assignees").first({ id });
    if (!task) return undefined;
    const people = task.status === "done" ? task.assignees : [];
    return {
      project: task.project,
      credits: people.map(({ userId }) => ({ userId, kind: "task" })),
    };
  },

  async session(tx, id) {
    const { TestSession } = tx.orm.core;
    await TestSession.where({ id }).forNoKeyUpdate().first();
    const session = await TestSession.include("project").include("feedback").first({ id });
    if (!session) return undefined;
    const { project, feedback } = session;
    return { project, credits: feedback.map(({ userId }) => ({ userId, kind: "feedback" })) };
  },
};

/** Tells other modules who did what for the studio. */
export function createCredits(client: DatabaseClient) {
  return {
    /**
     * Locks the work before it reads what is known about it. So when two jobs look at the same work,
     * the second one waits, and then sees the latest.
     */
    async of(tx: Transaction, { kind, id }: WorkReference): Promise<Work | undefined> {
      return readers[kind]?.(tx, id);
    },

    /** All work that can have brought someone credit so far. */
    async all(): Promise<WorkReference[]> {
      const { Report, Task, TestSession } = client.orm.core;
      const [reports, tasks, sessions] = await Promise.all([
        Report.where((report) => report.status.in(["accepted", "done"])).all(),
        Task.where({ status: "done" }).all(),
        TestSession.all(),
      ]);
      const refer = (kind: CardKind, found: { id: string }[]) =>
        found.map(({ id }): WorkReference => ({ kind, id }));
      return [...refer("report", reports), ...refer("task", tasks), ...refer("session", sessions)];
    },
  };
}
