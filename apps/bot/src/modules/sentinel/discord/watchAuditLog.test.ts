import { AuditLogEvent, type GuildAuditLogsEntry } from "discord.js";
import { expect, test } from "vitest";
import { readEntry } from "./watchAuditLog.ts";

const createdAt = new Date("2026-12-28T12:00:00Z");
const read = (entry: object) => {
  const about = {
    id: "1",
    targetId: "ada",
    executorId: "mod",
    reason: " ",
    createdAt,
    changes: [],
  };
  return readEntry({ ...about, ...entry } as unknown as GuildAuditLogsEntry, "server");
};

test("bans, kicks and timeouts by hand are recognized", () => {
  expect(read({ action: AuditLogEvent.MemberBanAdd })).toMatchObject({
    kind: "ban",
    lifted: false,
    reason: null,
    moderatorId: "mod",
  });
  expect(read({ action: AuditLogEvent.MemberBanRemove })).toMatchObject({ lifted: true });
  expect(read({ action: AuditLogEvent.MemberKick, reason: "Spam" })).toMatchObject({
    kind: "kick",
    reason: "Spam",
  });

  const key = "communication_disabled_until";
  const until = "2026-12-29T12:00:00+00:00";
  const update = { action: AuditLogEvent.MemberUpdate };
  expect(read({ ...update, changes: [{ key, new: until }] })).toMatchObject({
    kind: "timeout",
    lifted: false,
    expiresAt: new Date(until),
  });
  expect(read({ ...update, changes: [{ key, old: until }] })).toMatchObject({ lifted: true });
});

test("everything else in the audit log is left alone", () => {
  const nickname = { action: AuditLogEvent.MemberUpdate, changes: [{ key: "nick", new: "Ada" }] };
  expect(read(nickname)).toBeUndefined();
  expect(read({ action: AuditLogEvent.ChannelCreate })).toBeUndefined();
  expect(read({ action: AuditLogEvent.MemberKick, executorId: null })).toBeUndefined();
});
