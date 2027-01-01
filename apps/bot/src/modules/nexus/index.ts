import type { Client } from "discord.js";
import type { Logger } from "../../platform/logging/createLogger.ts";
import type { Core, CoreOptions } from "../core/index.ts";
import { createProfileFeature } from "./discord/createProfileFeature.ts";
import { createLeaderboardFeature } from "./discord/createLeaderboardFeature.ts";
import { registerNexusJobs } from "./discord/registerNexusJobs.ts";
import { watchChat } from "./discord/watchChat.ts";
import { createLedger } from "./services/createLedger.ts";
import { createProfiles } from "./services/createProfiles.ts";
import { createXpRules } from "./services/createXpRules.ts";
import { settleWork } from "./services/jobs.ts";
import { createChat } from "./services/createChat.ts";
import { createBoards } from "./services/createBoards.ts";

/** The same building blocks as Core, and Core itself. */
export interface NexusOptions extends CoreOptions {
  readonly core: Core;
  readonly discord: Client;
  readonly logger: Logger;
}

/** Everything about the community: XP, levels, profiles and leaderboards. */
export function createNexus(options: NexusOptions) {
  const { core, discord, logger } = options;
  const rules = createXpRules(options);
  const ledger = createLedger(options, rules);
  const boards = createBoards(options);
  const profiles = createProfiles(options, rules);

  core.followWork(settleWork);
  registerNexusJobs({ ...options, rules, ledger });
  watchChat(discord, createChat(rules, ledger), logger);

  return {
    features: [createProfileFeature(profiles), createLeaderboardFeature(core.projects, boards)],
  };
}
