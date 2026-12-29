import { caseKinds, type CaseKind } from "../domain/cases.ts";
import type { Dependencies } from "./dependencies.ts";

/** Something that staff did in Discord without the bot, as Discord's audit log tells it. */
export interface HandAction {
  readonly entryId: string;
  readonly serverId: string;
  readonly kind: Exclude<CaseKind, "warning">;
  /** They ended a ban or a timeout instead of starting one. */
  readonly lifted: boolean;
  readonly memberId: string;
  readonly moderatorId: string;
  readonly reason: string | null;
  readonly expiresAt: Date | null;
  readonly createdAt: Date;
}

export type HandRecords = ReturnType<typeof createHandRecords>;

export function createHandRecords({ client, audit, book, enforcer }: Dependencies) {
  return {
    /** Gives it a case, or closes the case that it ends. Safe to run twice for the same entry. */
    async save(action: HandAction): Promise<void> {
      const { entryId, serverId, kind, lifted, memberId, moderatorId, createdAt } = action;
      if (await client.orm.sentinel.CaseEvent.first({ entryId })) return;
      const memberName = await enforcer.nameOf(memberId);
      const reason = action.reason ?? "No reason given";
      const about = { serverId, kind, memberId, memberName, reason, createdAt };
      const by = { actorId: moderatorId, entryId, createdAt };
      const { name, did } = caseKinds[kind];

      const actor = { serverId, userId: moderatorId, roleIds: [], ownsServer: false };
      await audit.change(actor, async (tx, record) => {
        // Checked again, because two bots overlap for a moment whenever a new version starts.
        if (await tx.orm.sentinel.CaseEvent.first({ entryId })) return;

        if (lifted) {
          const active = { serverId, memberId, kind, status: "active" } as const;
          const found =
            (await tx.orm.sentinel.Case.first(active)) ??
            (await book.adopt(tx, { ...about, reason: "Nobody knows" }));
          const line = { ...by, summary: "ended it by hand", after: action.reason };
          await book.close(tx, found.id, "revoked", line);
          const summary = `ended the ${name.toLowerCase()} of <@${memberId}> by hand (case ${found.number})`;
          record({ action: "case.revoke", summary, before: "active", after: "revoked" });
          return;
        }

        const { expiresAt } = action;
        const values = { ...about, source: "discord", moderatorId, expiresAt } as const;
        const found = await book.open(tx, values, { ...by, summary: "did it by hand" });
        await book.settle(tx, found, false);
        record({
          action: `case.${kind}`,
          summary: `${did} <@${memberId}> by hand (case ${found.number}): ${reason}`,
          before: null,
          after: { case: found.number, until: expiresAt?.toISOString() ?? null },
        });
      });
    },
  };
}
