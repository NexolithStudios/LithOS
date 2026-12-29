import type { Client } from "discord.js";
import type { Access } from "../../platform/access/createAccess.ts";
import type { AuditLog } from "../../platform/audit/createAuditLog.ts";
import type { DatabaseClient } from "../../platform/database/createDatabase.ts";
import type { Publisher } from "../../platform/discord/createPublisher.ts";
import type { JobQueue } from "../../platform/jobs/createJobQueue.ts";
import type { JobWorker } from "../../platform/jobs/createJobWorker.ts";
import type { Logger } from "../../platform/logging/createLogger.ts";
import { createAppealsFeature } from "./discord/createAppealsFeature.ts";
import { createEnforcer } from "./discord/createEnforcer.ts";
import { createGuard } from "./discord/createGuard.ts";
import { createModerationFeature } from "./discord/createModerationFeature.ts";
import { createProtectionFeature, protectionPage } from "./discord/createProtectionFeature.ts";
import { createRaidFeature } from "./discord/createRaidFeature.ts";
import {
  createSentinelSettingsFeature,
  moderationPage,
} from "./discord/createSentinelSettingsFeature.ts";
import { registerRuleJobs } from "./discord/registerRuleJobs.ts";
import { registerSentinelJobs } from "./discord/registerSentinelJobs.ts";
import { watchAuditLog } from "./discord/watchAuditLog.ts";
import { watchMembers } from "./discord/watchMembers.ts";
import { createAppeals } from "./services/createAppeals.ts";
import { createCaseBook } from "./services/createCaseBook.ts";
import { createGate } from "./services/createGate.ts";
import { createHandRecords } from "./services/createHandRecords.ts";
import { createModeration } from "./services/createModeration.ts";
import { createProtection } from "./services/createProtection.ts";
import { createRaids } from "./services/createRaids.ts";
import { createRuleActions } from "./services/createRuleActions.ts";
import { createRuleBook } from "./services/createRuleBook.ts";
import { createSentinelSettings } from "./services/createSentinelSettings.ts";

export interface SentinelOptions {
  readonly client: DatabaseClient;
  readonly queue: JobQueue;
  readonly worker: JobWorker;
  readonly publisher: Publisher;
  readonly access: Access;
  readonly audit: AuditLog;
  readonly discord: Client;
  readonly logger: Logger;
}

/** Everything about members who break the rules: cases, appeals, and rules that act by themselves. */
export function createSentinel(options: SentinelOptions) {
  const { client, queue, worker, publisher, access, audit, discord, logger } = options;
  const book = createCaseBook(client, queue);
  const enforcer = createEnforcer(discord, publisher);
  const dependencies = { client, access, audit, book, enforcer };

  const settings = createSentinelSettings(dependencies);
  const moderation = createModeration(dependencies, settings);
  const appeals = createAppeals(dependencies, moderation);
  const records = createHandRecords(dependencies);

  const guard = createGuard(discord);
  const ruleBook = createRuleBook(dependencies, guard, settings);
  const actions = createRuleActions(client, queue, guard, moderation);
  const protection = createProtection(access, guard, ruleBook, actions);
  const shared = { client, queue, access, audit, guard, ruleBook, actions };
  const raids = createRaids(shared);
  const gate = createGate({ ...shared, raids });

  registerSentinelJobs({ worker, publisher, book, settings, enforcer, moderation });
  registerRuleJobs({ ...shared, worker, publisher, settings, moderation, raids });
  const auditLog = watchAuditLog(discord, records, settings, logger);
  const members = watchMembers(discord, { protection, gate, ruleBook }, logger);

  return {
    features: [
      createModerationFeature({ moderation, appeals }),
      createAppealsFeature(appeals, discord),
      createSentinelSettingsFeature(settings, ruleBook),
      createProtectionFeature(ruleBook),
      createRaidFeature(raids, gate, ruleBook),
    ],
    settingsPages: [moderationPage, protectionPage],
    async start(): Promise<void> {
      await Promise.all([auditLog.catchUp(), members.catchUp()]);
    },
  };
}
