import type { Actor } from "../../../platform/access/actor.ts";
import type { Dependencies } from "./dependencies.ts";
import { placeOf } from "./placeOf.ts";

/** More than anyone sees, because some of these people may have left the server. */
const FOUND = 50;

export const periods = { ever: "All time", month: "This month" } as const;
export type Period = keyof typeof periods;

export interface Standing {
  readonly userId: string;
  readonly xp: number;
}

export type Boards = ReturnType<typeof createBoards>;
export type Board = Awaited<ReturnType<Boards["view"]>>;

function startOfMonth(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Who has the most XP. */
export function createBoards({ client, core }: Pick<Dependencies, "client" | "core">) {
  async function overall(actor: Actor) {
    const { serverId, userId } = actor;
    const { Profile } = client.orm.nexus;
    const [standings, own] = await Promise.all([
      Profile.where({ serverId })
        .where((profile) => profile.xp.gt(0))
        .orderBy((profile) => profile.xp.desc())
        .limit(FOUND)
        .all(),
      Profile.first({ serverId, userId }),
    ]);
    const xp = own?.xp ?? 0;
    return { standings, own: xp > 0 ? { xp, place: await placeOf(client, serverId, xp) } : null };
  }

  /** Adds up the ledger, for a project or since a day. */
  async function addUp({ serverId, userId }: Actor, projectId: string | null, since: Date | null) {
    let entries = client.orm.nexus.XpEntry.where({ serverId, takenBackAt: null });
    if (projectId) entries = entries.where({ projectId });
    if (since) entries = entries.where((entry) => entry.createdAt.gte(since));
    const sums = await entries.groupBy("userId").aggregate((sum) => ({ xp: sum.sum("amount") }));
    const standings = sums
      .map((row) => ({ userId: row.userId, xp: row.xp ?? 0 }))
      .filter(({ xp }) => xp > 0)
      .sort((a, b) => b.xp - a.xp);
    const own = standings.find((standing) => standing.userId === userId);
    const ahead = standings.filter(({ xp }) => xp > (own?.xp ?? 0));
    return {
      standings: standings.slice(0, FOUND),
      own: own ? { xp: own.xp, place: ahead.length + 1 } : null,
    };
  }

  return {
    /** The board of the whole server or of one project. */
    async view(actor: Actor, reference: string | null, period: Period) {
      const project = reference ? await core.projects.find(actor, reference) : null;
      const since = period === "month" ? startOfMonth() : null;
      const board =
        project || since ? await addUp(actor, project?.id ?? null, since) : await overall(actor);
      return { ...board, project, period };
    },
  };
}
