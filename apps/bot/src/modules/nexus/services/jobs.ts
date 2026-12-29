import { z } from "zod";
import { defineJob } from "../../../platform/jobs/defineJob.ts";
import { workReference } from "../../core/index.ts";

/** Brings the XP for a task, a report or a test in line with what is true now. */
export const settleWork = defineJob("nexus.settleWork", workReference);

/** The same for all work so far. */
export const settleEverything = defineJob("nexus.settleEverything", z.object({}));

/** Tells everyone that someone reached a level. */
export const announceLevel = defineJob(
  "nexus.announceLevel",
  z.object({ serverId: z.string(), userId: z.string(), level: z.int() }),
);
