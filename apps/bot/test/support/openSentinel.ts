import { vi } from "vitest";
import { createAppeals } from "../../src/modules/sentinel/services/createAppeals.ts";
import { createCaseBook } from "../../src/modules/sentinel/services/createCaseBook.ts";
import { createHandRecords } from "../../src/modules/sentinel/services/createHandRecords.ts";
import { createModeration } from "../../src/modules/sentinel/services/createModeration.ts";
import { createSentinelSettings } from "../../src/modules/sentinel/services/createSentinelSettings.ts";
import type { Enforcer } from "../../src/modules/sentinel/services/enforcer.ts";
import type { Actor } from "../../src/platform/access/actor.ts";
import { createAccess } from "../../src/platform/access/createAccess.ts";
import { createAccessEditor } from "../../src/platform/access/createAccessEditor.ts";
import { createAuditLog } from "../../src/platform/audit/createAuditLog.ts";
import { createJobQueue } from "../../src/platform/jobs/createJobQueue.ts";
import { openDatabase } from "./openDatabase.ts";

let servers = 0;

/** Where everyone stands. Whoever isn't listed isn't in the server. */
const ranks: Readonly<Record<string, number>> = {
  owner: Infinity,
  bot: 9,
  admin: 8,
  mod: 5,
  ada: 1,
  bob: 1,
};

/** All services of Sentinel in a server of their own, with a stand-in for Discord. */
export async function openSentinel(name: string) {
  const { client, close } = openDatabase();
  const queue = createJobQueue(client);
  const audit = createAuditLog(client, queue);
  const access = createAccess(client, () => Promise.resolve(new Map()));
  const editor = createAccessEditor(access, audit);
  const book = createCaseBook(client, queue);

  const standing = (userId: string) => ({ userId, rank: ranks[userId] ?? 0 });
  const enforcer = {
    nameOf: vi.fn((userId: string) => Promise.resolve(userId)),
    examine: vi.fn<Enforcer["examine"]>((actor, memberId) =>
      Promise.resolve({
        actor: standing(actor.userId),
        bot: { ...standing("bot"), can: ["warning", "timeout", "kick", "ban"] },
        member: memberId in ranks ? { ...standing(memberId), isAdministrator: false } : undefined,
      }),
    ),
    tell: vi.fn(() => Promise.resolve(true)),
    untell: vi.fn(() => Promise.resolve()),
    carryOut: vi.fn(() => Promise.resolve()),
    undo: vi.fn(() => Promise.resolve()),
    findBan: vi.fn<Enforcer["findBan"]>(() => Promise.resolve(undefined)),
    purge: vi.fn(() => Promise.resolve(3)),
  } satisfies Enforcer;

  const dependencies = { client, access, audit, book, enforcer };
  const settings = createSentinelSettings(dependencies);
  const moderation = createModeration(dependencies, settings);

  servers += 1;
  const serverId = `${name} ${servers}`;
  const actor = (userId: string, ...roleIds: string[]): Actor => {
    return { serverId, userId, roleIds, ownsServer: userId === "owner" };
  };
  const owner = actor("owner");
  await editor.setRoles(owner, "moderator", ["mods"]);

  return {
    ...{ client, close, queue, access, audit, editor, book, enforcer, settings, moderation },
    dependencies,
    ...{ serverId, actor, owner },
    appeals: createAppeals(dependencies, moderation),
    records: createHandRecords(dependencies),
    mod: actor("mod", "mods"),
    member: actor("ada"),
  };
}
