import type { DatabaseClient } from "../../../platform/database/createDatabase.ts";

/** The place of someone with this much XP in the whole server, counted from 1. */
export async function placeOf(
  client: DatabaseClient,
  serverId: string,
  xp: number,
): Promise<number> {
  const { ahead } = await client.orm.nexus.Profile.where({ serverId })
    .where((profile) => profile.xp.gt(xp))
    .aggregate((totals) => ({ ahead: totals.count() }));
  return ahead + 1;
}
