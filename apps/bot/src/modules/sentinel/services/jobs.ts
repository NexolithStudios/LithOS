import { z } from "zod";
import { defineJob } from "../../../platform/jobs/defineJob.ts";

const oneCase = z.object({ caseId: z.string() });
const oneRaid = z.object({ raidId: z.string() });
const oneMember = z.object({ serverId: z.string(), memberId: z.string(), roleId: z.string() });

/** Brings every message about a case in line with what is saved. Safe to run at any time. */
export const showCase = defineJob("sentinel.showCase", oneCase);

/** Ends a ban or a timeout when its time is over. */
export const endCase = defineJob("sentinel.endCase", oneCase);

/** Writes something in the channel for staff. */
export const tellStaff = defineJob(
  "sentinel.tellStaff",
  z.object({ serverId: z.string(), words: z.string() }),
);

/** Tells staff about a young account. Without a date, they don't have to wait. */
export const showYoung = defineJob(
  "sentinel.showYoung",
  z.object({
    serverId: z.string(),
    memberId: z.string(),
    why: z.string(),
    until: z.coerce.date().nullable(),
  }),
);

/** Takes the holding role away again. */
export const release = defineJob("sentinel.release", oneMember);

/** Does what the rule says when a raid begins, and tells staff about it. */
export const startRaid = defineJob("sentinel.startRaid", oneRaid);

/** Looks whether a raid is over, and brings its message up to date. */
export const followRaid = defineJob("sentinel.followRaid", oneRaid);

/** Kicks one of the people who joined during a raid, in the name of whoever decided that. */
export const kickRaider = defineJob(
  "sentinel.kickRaider",
  z.object({
    memberId: z.string(),
    actor: z.object({
      serverId: z.string(),
      userId: z.string(),
      roleIds: z.array(z.string()),
      ownsServer: z.boolean(),
    }),
  }),
);

/** Brings Discord's AutoMod in line with the rules of every server. */
export const applyFilters = defineJob("sentinel.applyFilters", z.object({}));
