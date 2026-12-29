import { z } from "zod";
import { defineJob } from "../../../platform/jobs/defineJob.ts";

const cardKinds = ["task", "report", "post", "session"] as const;
export type CardKind = (typeof cardKinds)[number];

/** Something that has a card. */
export const workReference = z.object({ kind: z.enum(cardKinds), id: z.string() });
export type WorkReference = z.infer<typeof workReference>;

/** Brings the message about something in line with what is saved. Safe to run at any time. */
export const updateCard = defineJob("core.updateCard", workReference);

/** Deletes the message about something that no longer exists. */
export const removeCard = defineJob("core.removeCard", z.object({ key: z.string() }));

export const cardKey = (kind: CardKind, id: string) => `${kind}:${id}`;

/** Asks the team whether a new version should become a release. */
export const offerRelease = defineJob(
  "core.offerRelease",
  z.object({ projectId: z.string(), version: z.string() }),
);

/** Tells people that a task is theirs now. */
export const announceAssignment = defineJob(
  "core.announceAssignment",
  z.object({ taskId: z.string(), userIds: z.array(z.string()) }),
);
