import type { Actor } from "../../../platform/access/actor.ts";
import type { Situation } from "../domain/rank.ts";
import type { Case } from "./createCaseBook.ts";

/**
 * What Sentinel asks Discord to do. The services only know this list, so tests don't need Discord.
 */
export interface Enforcer {
  nameOf(userId: string): Promise<string>;
  /** Where the actor, the member and the bot stand right now. */
  examine(actor: Actor, memberId: string): Promise<Situation>;
  /**
   * Writes to the member, or brings that message up to date. Says whether it worked, because many
   * people don't accept messages.
   */
  tell(found: Case): Promise<boolean>;
  /** Takes back what `tell` wrote. */
  untell(found: Case): Promise<void>;
  /** `deleteSeconds` is for bans: how much of what they wrote goes too. */
  carryOut(found: Case, deleteSeconds: number): Promise<void>;
  /** Ends a ban or a timeout. Fine when it is already over. Nobody asked when its time was over. */
  undo(found: Case, askedBy: string | null, reason: string): Promise<void>;
  /** Nothing when they aren't banned. */
  findBan(serverId: string, memberId: string): Promise<{ reason: string } | undefined>;
  /** Deletes the latest messages in a channel, of one person or of everyone. Returns how many. */
  purge(channelId: string, count: number, authorId: string | null): Promise<number>;
}
