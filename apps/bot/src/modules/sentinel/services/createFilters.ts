import { isFilter, type Rule, type RuleKind } from "../domain/rules.ts";
import type { SentinelSettings } from "./createSentinelSettings.ts";
import type { Dependencies } from "./dependencies.ts";
import type { Filter, Guard } from "./guard.ts";

/** Keeps Discord's AutoMod in line with the rules that it carries out. */
export function createFilters(
  { client, access }: Dependencies,
  guard: Guard,
  settings: SentinelSettings,
) {
  /** The Discord roles whose members the rules leave alone. */
  async function trustedRoles(serverId: string): Promise<string[]> {
    const { bindings, overrides } = await access.rules(serverId);
    const known = new Set([
      ...bindings.map(({ discordRoleId }) => discordRoleId),
      ...overrides.flatMap((entry) => (entry.subjectType === "role" ? [entry.subjectId] : [])),
    ]);
    const trusted: string[] = [];
    for (const roleId of known) {
      const someone = { serverId, userId: "", roleIds: [roleId], ownsServer: false };
      if (await access.can(someone, "rules.skip")) trusted.push(roleId);
    }
    return trusted;
  }

  return {
    /** Returns the ID of the rule in Discord. Nothing for the rules that the bot does itself. */
    async apply<Kind extends RuleKind>(
      serverId: string,
      kind: Kind,
      { mode, settings: chosen }: Rule<Kind>,
      skippedChannelIds: readonly string[],
    ): Promise<string | null> {
      if (!isFilter(kind)) return null;
      const knownId = (await client.orm.sentinel.Rule.first({ serverId, kind }))?.discordRuleId;
      if (mode === "off" && !knownId) return null;
      const filter = {
        ...{ kind, mode, settings: chosen, skippedChannelIds },
        channelId: await settings.channel(serverId),
        skippedRoleIds: await trustedRoles(serverId),
      } as Filter;
      return guard.applyFilter(serverId, filter, knownId ?? null);
    },
  };
}
