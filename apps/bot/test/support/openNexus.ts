import type { WorkReference } from "../../src/modules/core/index.ts";
import { createCredits } from "../../src/modules/core/services/createCredits.ts";
import { createLedger } from "../../src/modules/nexus/services/createLedger.ts";
import { createXpRules } from "../../src/modules/nexus/services/createXpRules.ts";
import { openCore } from "./openCore.ts";

/** Nexus on top of a real Core, in a server of its own. */
export async function openNexus(name: string) {
  const services = await openCore(name);
  const { client, projects, teams, serverId } = services;
  const core = {
    credits: createCredits(client),
    projects: projects.directory,
    teamsOf: teams.of.bind(teams),
  };
  const dependencies = { ...services, core };
  const rules = createXpRules(dependencies);
  const ledger = createLedger(dependencies, rules);
  const { Profile, XpEntry } = client.orm.nexus;

  /** The total on the profile. It has to be the same as the sum of the ledger. */
  async function xpOf(userId: string): Promise<number> {
    const profile = await Profile.first({ serverId, userId });
    const entries = await XpEntry.where({ serverId, userId, takenBackAt: null }).all();
    const total = entries.reduce((sum, { amount }) => sum + amount, 0);
    if ((profile?.xp ?? 0) !== total) throw new Error(`${userId}: the total isn't ${total}`);
    return total;
  }

  /** What Core makes Nexus do after a change. */
  const settle = (kind: WorkReference["kind"], id: string) => ledger.settle({ kind, id });

  return { ...dependencies, rules, ledger, xpOf, settle };
}
