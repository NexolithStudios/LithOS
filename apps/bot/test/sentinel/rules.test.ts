import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { Refusal } from "../../src/platform/access/refusal.ts";
import { openRules } from "../support/openRules.ts";

const sentinel = await openRules("rules");
const { ruleBook, guard, owner, mod, member, settings, audit, serverId } = sentinel;
afterAll(sentinel.close);
beforeEach(() => {
  vi.clearAllMocks();
});

test("only people who can change settings can change rules", async () => {
  for (const someone of [mod, member]) {
    await expect(ruleBook.view(someone)).rejects.toThrow("change settings");
    await expect(ruleBook.setMode(someone, "spam", "enforce")).rejects.toThrow("change settings");
    await expect(ruleBook.configure(someone, "spam", {})).rejects.toThrow("change settings");
    await expect(ruleBook.setSites(someone, "a.example", "")).rejects.toThrow("change settings");
    await expect(ruleBook.setHoldingRole(someone, "9")).rejects.toThrow("change settings");
    await expect(ruleBook.setSkippedChannels(someone, ["1"])).rejects.toThrow("change settings");
  }
  expect((await ruleBook.view(owner)).rules.spam.mode).toBe("off");
});

test("a change counts right away and is written down", async () => {
  expect((await ruleBook.current(serverId)).rules.spam.mode).toBe("off");
  await ruleBook.setMode(owner, "spam", "watch");
  await ruleBook.configure(owner, "spam", { copies: "3", minutes: "0", points: "2" });
  const { spam } = (await ruleBook.current(serverId)).rules;
  expect(spam).toMatchObject({ mode: "watch", settings: { copies: 3, messages: 8, minutes: 0 } });
  const [entry] = await audit.latest(serverId, 1);
  expect(entry).toMatchObject({ action: "rules.spam", summary: "changed the rule “Spam”" });
  expect(entry?.before).toMatchObject({ settings: { copies: 4 } });
});

test("a rule that can't work is refused", async () => {
  const none = { points: "0", minutes: "0" };
  await expect(ruleBook.configure(owner, "links", none)).rejects.toThrow("at least 1 point");
  await expect(ruleBook.setMode(owner, "words", "watch")).rejects.toThrow("Add some words");
  await expect(ruleBook.setMode(owner, "gate", "enforce")).rejects.toThrow("holding role");
  await expect(ruleBook.demandAllOff(serverId)).rejects.toThrow("under Protection");

  await settings.setChannel(owner, null);
  await expect(ruleBook.setMode(owner, "links", "watch")).rejects.toThrow("Choose a channel");
  await settings.setChannel(owner, "cases");

  await ruleBook.setHoldingRole(owner, "9");
  await ruleBook.setMode(owner, "gate", "watch");
  await expect(ruleBook.setHoldingRole(owner, null)).rejects.toThrow("needs this role");
  await ruleBook.configure(owner, "gate", { days: "7", kick: "yes" });
  await ruleBook.setHoldingRole(owner, null);
});

test("lists of sites are cleaned up", async () => {
  await ruleBook.setSites(owner, "https://www.B.example/\na.example, a.example", "ok.a.example");
  const { sites } = await ruleBook.current(serverId);
  expect(sites).toEqual({ blocked: ["a.example", "b.example"], allowed: ["ok.a.example"] });
  await expect(ruleBook.setSites(owner, "a.example", "a.example")).rejects.toThrow("both lists");
  await expect(ruleBook.setSites(owner, "nonsense", "")).rejects.toThrow("isn't an address");
  expect((await ruleBook.view(owner)).sites).toEqual(sites);
});

test("Discord's AutoMod follows the settings, and staff are left out", async () => {
  await ruleBook.configure(owner, "words", { words: "bad\nworse", points: "0", minutes: "0" });
  expect(guard.applyFilter).not.toHaveBeenCalled();
  await ruleBook.setMode(owner, "words", "enforce");
  const wanted = {
    ...{ kind: "words", mode: "enforce", channelId: "cases" },
    ...{ skippedChannelIds: [], skippedRoleIds: ["mods"] },
    settings: { words: ["bad", "worse"], points: 0, minutes: 0 },
  };
  expect(guard.applyFilter).toHaveBeenLastCalledWith(serverId, wanted, null);
  expect(await ruleBook.kindOf(`${serverId} words`)).toBe("words");

  await ruleBook.setSkippedChannels(owner, ["5"]);
  const known = `${serverId} words`;
  expect(guard.applyFilter).toHaveBeenLastCalledWith(
    serverId,
    { ...wanted, skippedChannelIds: ["5"] },
    known,
  );
  expect(await ruleBook.filteredServers()).toContain(serverId);

  await ruleBook.setMode(owner, "words", "off");
  expect(await ruleBook.kindOf(known)).toBeUndefined();
  vi.clearAllMocks();
  await ruleBook.applyAll(serverId);
  expect(guard.applyFilter).not.toHaveBeenCalled();
});

test("when Discord refuses, nothing is saved", async () => {
  guard.applyFilter.mockRejectedValueOnce(new Refusal("Discord doesn't allow another rule."));
  await expect(ruleBook.setMode(owner, "mentions", "watch")).rejects.toThrow("another rule");
  expect((await ruleBook.view(owner)).rules.mentions.mode).toBe("off");
});
