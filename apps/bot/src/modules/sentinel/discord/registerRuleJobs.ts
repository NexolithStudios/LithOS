import type { DatabaseClient } from "../../../platform/database/createDatabase.ts";
import type { Publisher } from "../../../platform/discord/createPublisher.ts";
import { asMessage, note } from "../../../platform/discord/panel.ts";
import type { JobQueue } from "../../../platform/jobs/createJobQueue.ts";
import type { JobWorker } from "../../../platform/jobs/createJobWorker.ts";
import { describeRule } from "../domain/rules.ts";
import type { Moderation } from "../services/createModeration.ts";
import type { Raids } from "../services/createRaids.ts";
import type { RuleActions } from "../services/createRuleActions.ts";
import type { RuleBook } from "../services/createRuleBook.ts";
import type { SentinelSettings } from "../services/createSentinelSettings.ts";
import type { Guard } from "../services/guard.ts";
import * as jobs from "../services/jobs.ts";
import { heldPanel, raidPanel, youngPanel } from "./raidPanels.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

interface RuleJobs {
  readonly client: DatabaseClient;
  readonly queue: JobQueue;
  readonly worker: JobWorker;
  readonly publisher: Publisher;
  readonly settings: SentinelSettings;
  readonly guard: Guard;
  readonly moderation: Moderation;
  readonly ruleBook: RuleBook;
  readonly actions: RuleActions;
  readonly raids: Raids;
}

/** Everything the automatic rules do after the first moment. */
export function registerRuleJobs(services: RuleJobs): void {
  const { client, queue, worker, publisher, settings } = services;
  const { guard, moderation, ruleBook, actions, raids } = services;

  const showRaid = (raidId: string) =>
    publisher.show(
      `raid:${raidId}`,
      async () => {
        const raid = await raids.load(raidId);
        if (!raid) return undefined;
        const { serverId } = raid;
        const setup = await ruleBook.current(serverId);
        return {
          channelId: await settings.channel(serverId),
          panel: raidPanel(raid, setup),
          pingRoleId: setup.rules.raid.settings.roleId,
        };
      },
      raidId,
    );

  /** Looks at the raid again in a minute. The key keeps that to once, however it came about. */
  async function followSoon(raidId: string): Promise<void> {
    const minute = Math.floor(Date.now() / MINUTE_MS) + 1;
    const options = {
      runAt: new Date(Date.now() + MINUTE_MS),
      dedupeKey: `raid:${raidId}:${minute}`,
    };
    await queue.enqueue(client, jobs.followRaid, { raidId }, options);
  }

  worker.handle(jobs.tellStaff, async ({ serverId, words }, job) => {
    const channelId = await settings.channel(serverId);
    if (channelId) await publisher.send(channelId, asMessage(note(words)), job.id);
  });

  worker.handle(jobs.showYoung, async ({ serverId, memberId, why, until }, job) => {
    const channelId = await settings.channel(serverId);
    if (!channelId) return;
    const { does } = describeRule("gate", (await ruleBook.current(serverId)).rules.gate.settings);
    const panel = until ? heldPanel(memberId, why, until) : youngPanel(memberId, why, does);
    await publisher.send(channelId, asMessage(panel), job.id);
  });

  worker.handle(jobs.release, async ({ serverId, memberId, roleId }) => {
    const reason = "They don't have to wait anymore";
    await actions.attempt(guard.takeRole(serverId, memberId, roleId, reason));
  });

  worker.handle(jobs.startRaid, async ({ raidId }) => {
    // Staff should hear about it even if Discord can't pause the invites right now.
    try {
      await raids.start(raidId);
    } finally {
      await showRaid(raidId);
      await followSoon(raidId);
    }
  });

  worker.handle(jobs.followRaid, async ({ raidId }) => {
    const goesOn = await raids.follow(raidId);
    await showRaid(raidId);
    if (goesOn) await followSoon(raidId);
  });

  worker.handle(jobs.kickRaider, async ({ memberId, actor }) => {
    const reason = "Joined during a raid";
    const kick = { kind: "kick", minutes: null, memberId, reason, silent: true } as const;
    // Whoever left by now, or has a role above the moderator, stays as they are.
    await actions.attempt(moderation.punishByRule(actor, "raid", kick));
  });

  worker.handle(jobs.applyFilters, async () => {
    for (const serverId of await ruleBook.filteredServers()) {
      const [problem] = await actions.attempt(ruleBook.applyAll(serverId));
      if (!problem) continue;
      const words = `I can't keep Discord's AutoMod up to date. ${problem}`;
      await actions.tell(serverId, "filters", words, DAY_MS);
    }
  });
  worker.every(HOUR_MS, jobs.applyFilters, {});
}
