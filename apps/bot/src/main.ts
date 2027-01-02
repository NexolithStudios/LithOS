import { Events } from "discord.js";
import packageJson from "../package.json" with { type: "json" };
import { ConfigError, loadConfig, type Config } from "./config/loadConfig.ts";
import { createCore, createFindTeamRoles } from "./modules/core/index.ts";
import { createPulse } from "./modules/pulse/index.ts";
import { createSentinel } from "./modules/sentinel/index.ts";
import { createNexus } from "./modules/nexus/index.ts";
import { createAboutCommand } from "./platform/about/createAboutCommand.ts";
import { createAccess } from "./platform/access/createAccess.ts";
import { createAccessEditor } from "./platform/access/createAccessEditor.ts";
import { createPermissionsCommand } from "./platform/access/createPermissionsCommand.ts";
import { createAuditLog } from "./platform/audit/createAuditLog.ts";
import { registerStaffLog } from "./platform/audit/staffLog.ts";
import { createDatabase } from "./platform/database/createDatabase.ts";
import {
  connect,
  createDiscordClient,
  discordStatus,
} from "./platform/discord/createDiscordClient.ts";
import { createInteractionHandler } from "./platform/discord/createInteractionHandler.ts";
import { createPublisher } from "./platform/discord/createPublisher.ts";
import { registerCommands } from "./platform/discord/registerCommands.ts";
import { createHttpApp } from "./platform/http/createHttpApp.ts";
import { startHttpServer, type HttpServer } from "./platform/http/startHttpServer.ts";
import { registerJobCleanup } from "./platform/jobs/cleanUpJobs.ts";
import { createJobQueue } from "./platform/jobs/createJobQueue.ts";
import { createJobWorker } from "./platform/jobs/createJobWorker.ts";
import { createLogger } from "./platform/logging/createLogger.ts";
import { createServerSettings } from "./platform/settings/createServerSettings.ts";
import { createSettingsFeature } from "./platform/settings/createSettingsFeature.ts";
import { createStatusCheck } from "./platform/status/createStatusCheck.ts";
import { createBackups } from "./platform/backup/createBackups.ts";
import { registerBackups, saveBackup } from "./platform/backup/registerBackups.ts";
import { createTestFeature } from "./modules/nexus/discord/createTestFeature.ts";

const SHUTDOWN_LIMIT_MS = 10_000;
const DEV = process.env["LITHOS_DEV"] === "true";

function readConfig(): Config {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}

const config = readConfig();
const startedAt = new Date();
const logger = createLogger(config.logLevel);

const database = createDatabase(config.databaseUrl, logger);
const client = createDiscordClient(logger);
const getStatus = createStatusCheck({
  version: packageJson.version,
  startedAt,
  database,
  discord: () => discordStatus(client),
  lastBackup: config.backup && (() => queue.lastDone(saveBackup.kind)),
});

const queue = createJobQueue(database.client);
const worker = createJobWorker({ queue, client: database.client, logger });
const publisher = createPublisher(database.client, client);
registerJobCleanup(worker, queue, logger);
registerStaffLog(worker, database.client, publisher);
if (config.backup) {
  registerBackups(worker, createBackups(config.backup, config.databaseUrl), logger);
} else logger.info("there is no bucket for backups, so none are made");

const audit = createAuditLog(database.client, queue);
const access = createAccess(database.client, createFindTeamRoles(database.client));
const editor = createAccessEditor(access, audit);
const shared = { client: database.client, queue, worker, publisher, access, audit };
const core = createCore(shared);
const pulse = config.github && createPulse(config.github, { ...shared, core, logger });
if (!pulse) logger.info("GitHub isn't set up, so Pulse is off");
const sentinel = createSentinel({ ...shared, discord: client, logger });
const nexus = createNexus({ ...shared, core, discord: client, logger });
const settings = createServerSettings(database.client, access, audit, core.projects);

const features = [
  {
    commands: [
      createAboutCommand(getStatus),
      createPermissionsCommand(access, editor, core.projects),
    ],
  },
  createSettingsFeature(settings, editor, sentinel.settingsPages),
  ...(DEV ? [createTestFeature(process.env["LITHOS_TEST_ROLE_ID"], getStatus, shared)] : []),
  ...core.features,
  ...(pulse?.features ?? []),
  ...sentinel.features,
  ...nexus.features,
];
const interactions = createInteractionHandler(features, logger);
let httpServer: HttpServer | undefined;
let stopping = false;

/** Finishes work in progress, then disconnects. Gives up waiting after ten seconds. */
async function stop(reason: string, exitCode: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info({ reason }, "stopping");
  setTimeout(() => {
    logger.error("stopping took too long, leaving unfinished jobs for the next start");
    process.exit(1);
  }, SHUTDOWN_LIMIT_MS).unref();

  client.removeAllListeners(Events.InteractionCreate);
  client.removeAllListeners(Events.ShardReconnecting);
  await Promise.allSettled([interactions.drain(), worker.stop(), httpServer?.close()]);
  await Promise.allSettled([client.destroy(), database.close()]);
  logger.info("stopped");
  process.exit(exitCode);
}

process.on("SIGINT", () => void stop("SIGINT", 0));
process.on("SIGTERM", () => void stop("SIGTERM", 0));
process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "unexpected error");
  void stop("unexpected error", 1);
});
process.on("unhandledRejection", (error) => {
  logger.fatal({ err: error }, "unexpected rejection");
  void stop("unexpected rejection", 1);
});

// The library reconnects by itself. This only happens when it can't, for example because someone turned
// off a switch in the Developer Portal. A new start only asks for what is on.
client.on(Events.ShardDisconnect, () => void stop("Discord closed the connection for good", 1));
client.on(Events.InteractionCreate, (interaction) => void interactions.handle(interaction));
client.once(Events.ClientReady, (readyClient) => {
  logger.info({ user: readyClient.user.tag }, "connected to Discord");
  registerCommands(readyClient, features, config.devServerId, logger).catch((error: unknown) => {
    logger.error({ err: error }, "could not register commands");
  });
  worker.start();
  void pulse?.start();
  void sentinel.start();
});

try {
  const http = createHttpApp(getStatus);
  if (pulse) http.route("/", pulse.routes);
  httpServer = await startHttpServer(http, config.port);
  await connect(client, config.discordToken, logger);
} catch (error) {
  logger.fatal({ err: error }, "could not start");
  await stop("could not start", 1);
}
