import type { Actor } from "../../../platform/access/actor.ts";
import { Refusal } from "../../../platform/access/refusal.ts";
import { requireReason } from "../domain/cases.ts";
import type { Case } from "./createCaseBook.ts";
import type { Moderation } from "./createModeration.ts";
import type { Dependencies } from "./dependencies.ts";

const MAX_LISTED = 25;

export type Appeals = ReturnType<typeof createAppeals>;

/** Members ask for another look at a case. It works without being in the server. */
export function createAppeals({ client, audit, book }: Dependencies, moderation: Moderation) {
  /** Finds a case, but only for the member that it is about. */
  async function ownCase(userId: string, caseId: string): Promise<Case> {
    const found = await book.load(caseId);
    if (found?.memberId === userId) return found;
    throw new Refusal("I can't find that case.");
  }

  return {
    ownCase,

    /** What someone could appeal, newest first, in every server. */
    async listFor(userId: string) {
      return client.orm.sentinel.Case.where({ memberId: userId })
        .where((found) => found.status.in(["active", "done"]))
        .orderBy((found) => found.id.desc())
        .limit(MAX_LISTED)
        .all();
    },

    async send(userId: string, caseId: string, words: string): Promise<void> {
      const { serverId, number, status } = await ownCase(userId, caseId);
      if (status === "revoked") throw new Refusal("This case was already taken back.");
      const text = words.trim();
      if (text === "") throw new Refusal("Please write why we should look at it again.");
      const actor = { serverId, userId, roleIds: [], ownsServer: false };
      await audit.change(actor, async (tx, record) => {
        const once = { onConflict: "skip", conflictOn: ["caseId"] } as const;
        const added = await tx.orm.sentinel.Appeal.createAndCount([{ caseId, text }], once);
        if (added === 0) throw new Refusal("You already appealed this case.");
        await book.note(tx, caseId, { actorId: userId, summary: "appealed" });
        const summary = `appealed case ${number}`;
        record({ action: "appeal.send", summary, before: null, after: "waiting" });
      });
    },

    /** Accepting one means taking the case back, so that is in the other service. */
    async decline(actor: Actor, caseId: string, words: string): Promise<void> {
      const { number } = await moderation.findToChange(actor, caseId);
      const answer = requireReason(words);
      await audit.change(actor, async (tx, record) => {
        const waiting = tx.orm.sentinel.Appeal.where({ caseId, status: "waiting" });
        const decided = await waiting.updateFirst({
          status: "declined",
          reviewerId: actor.userId,
          answer,
          decidedAt: new Date(),
        });
        if (!decided) throw new Refusal("This appeal already has an answer.");
        const summary = "declined the appeal";
        await book.note(tx, caseId, { actorId: actor.userId, summary, after: answer });
        record({
          action: "appeal.decline",
          summary: `${summary} of case ${number}: ${answer}`,
          before: "waiting",
          after: "declined",
        });
      });
    },
  };
}
