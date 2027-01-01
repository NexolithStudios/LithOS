import type { Actor } from "../../../platform/access/actor.ts";
import { Refusal } from "../../../platform/access/refusal.ts";
import { levelOf, titleAt } from "../domain/levels.ts";
import type { RuleBook } from "./createXpRules.ts";
import type { Dependencies } from "./dependencies.ts";
import { placeOf } from "./placeOf.ts";

export const MAX_BIO = 200;

/** A few words about someone, from another module. */
export type ProfileNote = (userId: string) => Promise<string | undefined>;

export type Profiles = ReturnType<typeof createProfiles>;
export type ProfileView = Awaited<ReturnType<Profiles["view"]>>;

export function createProfiles(
  { client, access, audit, core }: Omit<Dependencies, "queue">,
  rules: RuleBook,
  notes: readonly ProfileNote[] = [],
) {
  return {
    /** Everything that others may know about someone. */
    async view(actor: Actor, userId: string) {
      const { serverId } = actor;
      const { Profile, XpEntry } = client.orm.nexus;
      const [profile, counts, teams, { titles }, said, isModerator] = await Promise.all([
        Profile.first({ serverId, userId }),
        XpEntry.where({ serverId, userId, takenBackAt: null })
          .groupBy("source")
          .aggregate((totals) => ({ count: totals.count() })),
        core.teamsOf(actor, userId),
        rules.load(serverId),
        Promise.all(notes.map((note) => note(userId))),
        access.can(actor, "members.moderate"),
      ]);
      const { xp = 0, bio = "" } = profile ?? {};
      const level = levelOf(xp);
      return {
        ...{ userId, xp, level, bio, teams },
        title: titleAt(titles, level),
        place: xp > 0 ? await placeOf(client, serverId, xp) : null,
        done: new Map(counts.map(({ source, count }) => [source, count])),
        notes: said.filter((note) => note !== undefined),
        isOwn: actor.userId === userId,
        canClear: isModerator && actor.userId !== userId && bio !== "",
      };
    },

    /** Everyone writes their own. Moderators can only delete one. */
    async setBio(actor: Actor, userId: string, text: string): Promise<void> {
      const bio = text.trim().replace(/\s+/g, " ").slice(0, MAX_BIO);
      const isOwn = actor.userId === userId;
      if (!isOwn) await access.demand(actor, "members.moderate");
      if (!isOwn && bio !== "") throw new Refusal("Only they can write that.");
      const { serverId } = actor;
      await audit.change(actor, async (tx, record) => {
        const { Profile } = tx.orm.nexus;
        const before = await Profile.first({ serverId, userId });
        await Profile.upsert({
          create: { serverId, userId, bio },
          update: { bio },
          conflictOn: ["serverId", "userId"],
        });
        if (isOwn) return;
        const summary = `deleted what <@${userId}> wrote on their profile`;
        record({ action: "profile.clear", summary, before: before?.bio ?? "", after: "" });
      });
    },
  };
}
