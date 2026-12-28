import { z } from "zod";
import type { JobWorker } from "../jobs/createJobWorker.ts";
import { defineJob } from "../jobs/defineJob.ts";
import type { Logger } from "../logging/createLogger.ts";
import type { Backups } from "./createBackups.ts";

const DAY_MS = 24 * 60 * 60_000;
/** 08:00 UTC, which is the middle of the night for the studio. */
const NIGHT_MS = 8 * 60 * 60_000;

export const saveBackup = defineJob("platform.saveBackup", z.object({}));

/** Saves the database every night, or as soon as the bot runs again. */
export function registerBackups(worker: JobWorker, backups: Backups, logger: Logger): void {
  worker.handle(saveBackup, async (_, { signal }) => {
    logger.info(await backups.save(signal), "saved a backup");
  });
  worker.every(DAY_MS, saveBackup, {}, NIGHT_MS);
}
