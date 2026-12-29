import type { Transaction } from "../../../platform/database/createDatabase.ts";
import type { CreditKind, WorkReference } from "../../core/index.ts";
import { levelOf } from "../domain/levels.ts";
import type { RuleBook } from "./createXpRules.ts";
import type { Dependencies } from "./dependencies.ts";
import { announceLevel, settleWork } from "./jobs.ts";

const DAY_MS = 24 * 60 * 60_000;

/** Nothing pays twice: a second entry like this one only changes the first. */
const ONCE = { conflictOn: ["serverId", "userId", "source", "reference"] } as const;

/** Until when someone is timed out. Nothing when they aren't. */
export type FindTimeout = (serverId: string, userId: string) => Promise<Date | null>;

const nobody: FindTimeout = () => Promise.resolve(null);

interface Change {
  readonly userId: string;
  readonly source: CreditKind | "chat";
  readonly amount: number;
  /** Set when the XP has to go again. */
  readonly takenBackAt: Date | null;
}

export type Ledger = ReturnType<typeof createLedger>;

/** Every change of someone's XP goes through here. The entry and the total are saved together. */
export function createLedger(
  { client, queue, core }: Pick<Dependencies, "client" | "queue" | "core">,
  rules: RuleBook,
) {
  /** Finds or creates a profile, and locks it. So two changes at once can't overwrite each other. */
  async function lockProfile(tx: Transaction, serverId: string, userId: string) {
    const { Server } = tx.orm.platform;
    const { Profile } = tx.orm.nexus;
    await Server.createAndCount([{ id: serverId }], { onConflict: "skip", conflictOn: ["id"] });
    const once = { onConflict: "skip", conflictOn: ["serverId", "userId"] } as const;
    await Profile.createAndCount([{ serverId, userId }], once);
    return Profile.where({ serverId, userId }).forUpdate().firstOrThrow();
  }

  /** `amount` is below zero when something is taken back. */
  async function add(
    tx: Transaction,
    profile: Awaited<ReturnType<typeof lockProfile>>,
    amount: number,
  ): Promise<void> {
    const { id, serverId, userId } = profile;
    const xp = profile.xp + amount;
    const level = Math.max(profile.level, levelOf(xp));
    await tx.orm.nexus.Profile.where({ id }).updateFirst({ xp, level });
    if (level > profile.level) await queue.enqueue(tx, announceLevel, { serverId, userId, level });
  }

  return {
    /**
     * Gives everyone what they deserve for a piece of work, and takes back what they don't deserve
     * anymore. Safe to run at any time. Whoever is timed out has to wait until that is over.
     */
    async settle(work: WorkReference, findTimeout: FindTimeout = nobody): Promise<void> {
      await client.transaction(async (tx) => {
        const found = await core.credits.of(tx, work);
        if (!found) return;
        const { credits, project } = found;
        const { serverId, id: projectId } = project;
        const { XpEntry } = tx.orm.nexus;
        const reference = work.id;
        const given = await XpEntry.where({ reference, takenBackAt: null }).all();
        const setup = await rules.load(serverId, tx);

        const changes: Change[] = [];
        for (const { userId, source, amount } of given) {
          const isDeserved = credits.some((one) => one.userId === userId && one.kind === source);
          if (!isDeserved) changes.push({ userId, source, amount, takenBackAt: new Date() });
        }
        const waiting: number[] = [];
        for (const { userId, kind: source } of credits) {
          if (given.some((entry) => entry.userId === userId && entry.source === source)) continue;
          const until = await findTimeout(serverId, userId);
          if (until) waiting.push(until.getTime());
          else changes.push({ userId, source, amount: setup[source], takenBackAt: null });
        }

        // Always in the same order. Otherwise two of these could wait for each other forever.
        changes.sort((a, b) => a.userId.localeCompare(b.userId));
        for (const { userId, source, ...values } of changes) {
          const profile = await lockProfile(tx, serverId, userId);
          const create = { serverId, userId, source, reference, projectId, ...values };
          await XpEntry.upsert({ create, update: values, ...ONCE });
          await add(tx, profile, values.takenBackAt ? -values.amount : values.amount);
        }

        if (waiting.length === 0) return;
        // Someone can end a timeout early, so this looks again after a day at the latest.
        const runAt = new Date(Math.min(...waiting, Date.now() + DAY_MS));
        await queue.enqueue(tx, settleWork, work, { runAt });
      });
    },

    /** Gives XP for a message, but never more than a day can bring. `day` is like 2027-01-31. */
    async addMessage(serverId: string, userId: string, day: string): Promise<void> {
      await client.transaction(async (tx) => {
        const profile = await lockProfile(tx, serverId, userId);
        const { chat, chatPerDay } = await rules.load(serverId, tx);
        const { XpEntry } = tx.orm.nexus;
        const key = { serverId, userId, source: "chat", reference: day } as const;
        const before = (await XpEntry.first(key))?.amount ?? 0;
        const amount = Math.min(chat, chatPerDay - before);
        if (amount <= 0) return;
        const update = { amount: before + amount };
        await XpEntry.upsert({ create: { ...key, amount }, update, ...ONCE });
        await add(tx, profile, amount);
      });
    },
  };
}
