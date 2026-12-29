import { Refusal } from "../../../platform/access/refusal.ts";
import type { DatabaseClient } from "../../../platform/database/createDatabase.ts";
import type { JobQueue } from "../../../platform/jobs/createJobQueue.ts";
import type { RuleKind } from "../domain/rules.ts";
import { AlreadyHandled } from "./createCaseBook.ts";
import type { Moderation, Punishment } from "./createModeration.ts";
import type { Guard } from "./guard.ts";
import { tellStaff } from "./jobs.ts";

/** Staff hear about the same thing once in this time, however often it happens. */
const ONCE_IN_MS = 10 * 60_000;

export type RuleActions = ReturnType<typeof createRuleActions>;

/** What all rules have in common: they tell staff, and they punish members. */
export function createRuleActions(
  client: DatabaseClient,
  queue: JobQueue,
  guard: Guard,
  moderation: Moderation,
) {
  /** Waits for something. Returns in words what didn't work, or what `work` says about it. */
  async function attempt(work: Promise<unknown>): Promise<string[]> {
    try {
      const problem = await work;
      return typeof problem === "string" ? [problem] : [];
    } catch (error) {
      if (error instanceof AlreadyHandled) return [];
      if (error instanceof Refusal) return [error.message];
      throw error;
    }
  }

  return {
    attempt,

    /** `about` says what makes two of these the same, such as the rule and the member. */
    async tell(serverId: string, about: string, words: string, onceIn = ONCE_IN_MS): Promise<void> {
      const dedupeKey = `tell:${serverId}:${about}:${Math.floor(Date.now() / onceIn)}`;
      await queue.enqueue(client, tellStaff, { serverId, words }, { dedupeKey });
    },

    punish(serverId: string, kind: RuleKind, wanted: Punishment): Promise<string[]> {
      const outcome = moderation.punishByRule(guard.self(serverId), kind, wanted);
      return attempt(outcome.then(({ problem }) => problem));
    },
  };
}
