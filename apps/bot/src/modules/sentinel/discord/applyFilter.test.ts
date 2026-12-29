import { Collection, type Guild } from "discord.js";
import { expect, test, vi } from "vitest";
import { readSettings } from "../domain/rules.ts";
import type { Filter } from "../services/guard.ts";
import { applyFilter } from "./applyFilter.ts";

const MENTIONS = 5;
const filter: Filter = {
  ...{ kind: "mentions", mode: "enforce", settings: readSettings("mentions", {}) },
  ...{ channelId: "cases", skippedChannelIds: ["ads", "deleted"], skippedRoleIds: ["mods"] },
};

/** A rule that is already in Discord, the way the bot would have made it. */
function known(more: object) {
  return {
    ...{ id: "1", name: "A rule", creatorId: "bot", triggerType: MENTIONS, enabled: true },
    triggerMetadata: { mentionTotalLimit: 8, keywordFilter: [] },
    actions: [
      { type: 1, metadata: {} },
      { type: 2, metadata: { channelId: "cases" } },
    ],
    exemptRoles: new Map([["mods", {}]]),
    exemptChannels: new Map([["ads", {}]]),
    edit: vi.fn(() => Promise.resolve()),
    delete: vi.fn(() => Promise.resolve()),
    ...more,
  };
}

function serverWith(...rules: ReturnType<typeof known>[]) {
  const create = vi.fn<(options: object) => Promise<unknown>>(() => Promise.resolve({ id: "new" }));
  const saved = new Collection(rules.map((rule) => [rule.id, rule]));
  const guild = {
    autoModerationRules: { fetch: () => Promise.resolve(saved), create },
    client: { user: { id: "bot" } },
    roles: { cache: new Map([["mods", {}]]) },
    channels: { cache: new Map(["cases", "ads"].map((id) => [id, {}])) },
  } as unknown as Guild;
  return { guild, create };
}

test("a filter becomes a rule in Discord, with only what still exists", async () => {
  const { guild, create } = serverWith();
  expect(await applyFilter(guild, filter, null)).toBe("new");
  expect(create.mock.calls[0]?.[0]).toMatchObject({
    ...{ name: "Sentinel: Mass mentions", triggerType: MENTIONS, enabled: true },
    ...{
      triggerMetadata: { mentionTotalLimit: 8 },
      exemptRoles: ["mods"],
      exemptChannels: ["ads"],
    },
    actions: [{ type: 1 }, { type: 2, metadata: { channel: "cases" } }],
  });
  await applyFilter(guild, { ...filter, mode: "watch" }, null);
  expect(create.mock.calls[1]?.[0]).toMatchObject({ actions: [{ type: 2 }] });
});

test("a rule is only changed when something is different", async () => {
  const same = known({});
  expect(await applyFilter(serverWith(same).guild, filter, "1")).toBe("1");
  expect(same.edit).not.toHaveBeenCalled();
  for (const difference of [
    { enabled: false },
    { triggerMetadata: { mentionTotalLimit: 20 } },
    { actions: [{ type: 2, metadata: { channelId: "cases" } }] },
    { exemptRoles: new Map() },
  ]) {
    const other = known(difference);
    await applyFilter(serverWith(other).guild, filter, null);
    expect(other.edit).toHaveBeenCalledTimes(1);
  }
});

test("rules that people made stay as they are", async () => {
  const theirs = known({ creatorId: "austin", name: "Block Mention Spam" });
  const { guild, create } = serverWith(theirs);
  await expect(applyFilter(guild, filter, null)).rejects.toThrow("Delete “Block Mention Spam”");
  expect(await applyFilter(guild, { ...filter, mode: "off" }, null)).toBeNull();
  expect(create).not.toHaveBeenCalled();
  expect(theirs.edit).not.toHaveBeenCalled();
  expect(theirs.delete).not.toHaveBeenCalled();

  const own = known({});
  await applyFilter(serverWith(own).guild, { ...filter, mode: "off" }, "1");
  expect(own.delete).toHaveBeenCalledTimes(1);
});
