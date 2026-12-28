import { Client } from "pg";
import { loadConfig } from "./config/loadConfig.ts";
import { createBackups } from "./platform/backup/createBackups.ts";
import { createLogger } from "./platform/logging/createLogger.ts";

/**
 * Runs before every start of the container. When RESTORE_BACKUP names a backup, such as
 * `day-28.dump`, it fills an empty database with it.
 */
const name = process.env["RESTORE_BACKUP"];
if (name) {
  const { backup, databaseUrl, logLevel } = loadConfig(process.env);
  if (!backup) throw new Error("RESTORE_BACKUP needs the settings of the bucket");
  const logger = createLogger(logLevel);

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  const known = await client.query("select from pg_namespace where nspname = 'platform'");
  await client.end();
  if (known.rowCount) {
    logger.info("the database isn't empty, so no backup is restored");
  } else {
    await createBackups(backup, databaseUrl).restore(name);
    logger.info({ name }, "restored a backup");
  }
}
