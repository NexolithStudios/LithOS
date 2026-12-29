import { z } from "zod";
import type { Publisher } from "../../../platform/discord/createPublisher.ts";
import type { JobWorker } from "../../../platform/jobs/createJobWorker.ts";
import { defineJob } from "../../../platform/jobs/defineJob.ts";
import type { CaseBook } from "../services/createCaseBook.ts";
import type { Moderation } from "../services/createModeration.ts";
import type { SentinelSettings } from "../services/createSentinelSettings.ts";
import type { Enforcer } from "../services/enforcer.ts";
import { endCase, showCase } from "../services/jobs.ts";
import { caseCard } from "./casePanels.ts";

const DAY_MS = 24 * 60 * 60_000;
const forgetEvidence = defineJob("sentinel.forgetEvidence", z.object({}));

interface SentinelJobs {
  readonly worker: JobWorker;
  readonly publisher: Publisher;
  readonly book: CaseBook;
  readonly settings: SentinelSettings;
  readonly enforcer: Enforcer;
  readonly moderation: Moderation;
}

/** Everything Sentinel does by itself. */
export function registerSentinelJobs(services: SentinelJobs): void {
  const { worker, publisher, book, settings, enforcer, moderation } = services;

  worker.handle(showCase, async ({ caseId }) => {
    const card = async () => {
      const found = await book.load(caseId);
      if (!found) return undefined;
      // After a raid, one message stands for all of its cases.
      const channelId = found.rule === "raid" ? null : await settings.channel(found.serverId);
      return { channelId, panel: caseCard(found) };
    };
    await publisher.show(`case:${caseId}`, card, caseId);
    const found = await book.load(caseId);
    if (!found) return;
    const { appeal, told, events } = found;
    // An appeal can come much later, so it gets a new message, where staff will see it.
    if (appeal) await publisher.show(`appeal:${caseId}`, card, appeal.id);
    // Right after it was sent, the message to the member still says what is true. Whoever appeals
    // without having one gets it then.
    if (events.length > 1 && (told || appeal)) await enforcer.tell(found);
  });

  worker.handle(endCase, ({ caseId }) => moderation.end(caseId));

  worker.handle(forgetEvidence, () => book.forgetEvidence());
  worker.every(DAY_MS, forgetEvidence, {});
}
