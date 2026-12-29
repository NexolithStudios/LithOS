import { afterAll, expect, test } from "vitest";
import type { HandAction } from "../../src/modules/sentinel/services/createHandRecords.ts";
import { openSentinel } from "../support/openSentinel.ts";

const sentinel = await openSentinel("appeals");
const { client, enforcer, moderation, appeals, records, book, mod, serverId } = sentinel;
afterAll(sentinel.close);

const ban = async (memberId: string) =>
  (await moderation.punish(mod, { memberId, reason: "Spam", kind: "ban", minutes: null })).done;

test("only the member can appeal, and only once", async () => {
  const { id } = await ban("eve");
  await expect(appeals.send("carl", id, "Let him in")).rejects.toThrow("can't find that case");
  await appeals.send("eve", id, "It was my brother");
  await expect(appeals.send("eve", id, "Please")).rejects.toThrow("already appealed");
  expect((await appeals.listFor("eve")).map((found) => found.id)).toEqual([id]);

  await appeals.decline(mod, id, "We saw the logs");
  await expect(appeals.decline(mod, id, "No")).rejects.toThrow("already has an answer");
  const found = await book.load(id);
  expect(found).toMatchObject({
    status: "active",
    appeal: { status: "declined", reviewerId: "mod", answer: "We saw the logs" },
  });
});

test("accepting an appeal takes the case back", async () => {
  const { id } = await ban("carl");
  await appeals.send("carl", id, "I'm sorry");
  await moderation.revoke(mod, id, "Welcome back");
  expect(enforcer.undo).toHaveBeenCalledTimes(1);
  expect(await book.load(id)).toMatchObject({
    status: "revoked",
    appeal: { status: "accepted", reviewerId: "mod", answer: "Welcome back" },
  });
  expect(await appeals.listFor("carl")).toEqual([]);
});

let entries = 0;
const byHand = (more: Partial<HandAction>): HandAction => {
  entries += 1;
  const about = { serverId, memberId: "carl", moderatorId: "admin", reason: "Raid" };
  const rest = { lifted: false, expiresAt: null, createdAt: new Date() };
  return { entryId: `entry ${entries}`, kind: "ban", ...about, ...rest, ...more };
};

test("a ban by hand gets one case, however often Discord tells about it", async () => {
  const action = byHand({});
  await Promise.all([records.save(action), records.save(action)]);
  await records.save(action);
  const [found, ...others] = await book.activeBans(serverId);
  expect(others.map(({ memberId }) => memberId)).toEqual(["eve"]);
  expect(found).toMatchObject({ source: "discord", moderatorId: "admin", reason: "Raid" });

  await records.save(byHand({ lifted: true, reason: null }));
  expect(await book.load(found?.id ?? "")).toMatchObject({ status: "revoked" });
  const [entry] = await sentinel.audit.latest(serverId, 1);
  expect(entry?.summary).toBe(`ended the ban of <@carl> by hand (case ${found?.number})`);
});

test("ending something that has no case yet still leaves a trace", async () => {
  await records.save(byHand({ kind: "timeout", lifted: true, memberId: "eve" }));
  const [found] = await book.ofMember(serverId, "eve");
  expect(found).toMatchObject({ kind: "timeout", status: "revoked", moderatorId: null });
  expect(found?.events.map(({ actorId }) => actorId)).toEqual([null, "admin"]);
  expect(await client.orm.sentinel.Case.where({ serverId, kind: "timeout" }).all()).toHaveLength(1);
});
