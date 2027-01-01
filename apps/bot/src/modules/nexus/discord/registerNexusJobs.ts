import { RESTJSONErrorCodes, type Client } from "discord.js";
import { ifExists } from "../../../platform/discord/askDiscord.ts";
import type { Publisher } from "../../../platform/discord/createPublisher.ts";
import { asMessage } from "../../../platform/discord/panel.ts";
import type { JobWorker } from "../../../platform/jobs/createJobWorker.ts";
import { titleAt } from "../domain/levels.ts";
import type { FindTimeout, Ledger } from "../services/createLedger.ts";
import type { RuleBook } from "../services/createXpRules.ts";
import type { Dependencies } from "../services/dependencies.ts";
import { announceLevel, settleEverything, settleWork } from "../services/jobs.ts";
import { levelPanel } from "./profilePanel.ts";

const WEEK_MS = 7 * 24 * 60 * 60_000;

interface NexusJobs extends Pick<Dependencies, "client" | "queue" | "core"> {
  readonly worker: JobWorker;
  readonly publisher: Publisher;
  readonly discord: Client;
  readonly rules: RuleBook;
  readonly ledger: Ledger;
}

export function registerNexusJobs(options: NexusJobs): void {
  const { client, queue, core, worker, publisher, discord, rules, ledger } = options;

  /** Asks Discord, so that timeouts that staff gave by hand count too. */
  const findTimeout: FindTimeout = async (serverId, userId) => {
    const guild = discord.guilds.cache.get(serverId);
    if (!guild) return null;
    const member = await ifExists(guild.members.fetch(userId), RESTJSONErrorCodes.UnknownMember);
    return member?.isCommunicationDisabled() ? member.communicationDisabledUntil : null;
  };

  worker.handle(settleWork, (work) => ledger.settle(work, findTimeout));

  // Counts what people did before there was any XP. Later, it finds nothing left to do.
  worker.handle(settleEverything, async (_, job) => {
    for (const work of await core.credits.all()) {
      await queue.enqueue(client, settleWork, work, { dedupeKey: `${job.id}:${work.id}` });
    }
  });
  worker.every(WEEK_MS, settleEverything, {});

  worker.handle(announceLevel, async ({ serverId, userId, level }, job) => {
    const { channelId, titles } = await rules.load(serverId);
    if (!channelId) return;
    const panel = levelPanel(userId, level, titleAt(titles, level));
    await publisher.send(channelId, asMessage(panel), job.id);
  });
}
