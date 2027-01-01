import type { ContainerBuilder, Message } from "discord.js";
import { expect, test } from "vitest";
import { readSettings, ruleKinds, type RuleKind } from "../domain/rules.ts";
import type { Raid } from "../services/createRaids.ts";
import type { Setup } from "../services/createRuleBook.ts";
import { heldPanel, raidPanel } from "./raidPanels.ts";
import { ruleForm, sitesForm } from "./ruleForms.ts";
import { protectionPanel, rulePanel } from "./rulePanels.ts";
import { readPost } from "../../../platform/discord/readPost.ts";

const long = Array.from({ length: 200 }, (_, index) => `site-number-${index}.example`);
const chosen: Partial<Record<RuleKind, unknown>> = {
  raid: { roleId: "7" },
  words: { words: Array.from({ length: 1_000 }, (_, index) => `word ${index}`) },
};
const setup: Setup = {
  rules: Object.fromEntries(
    ruleKinds.map((kind) => [
      kind,
      { mode: "enforce", settings: readSettings(kind, chosen[kind] ?? {}) },
    ]),
  ) as Setup["rules"],
  sites: { blocked: long, allowed: long },
  holdingRoleId: "9",
  skippedChannelIds: Array.from({ length: 25 }, (_, index) => String(index)),
};

const now = new Date();
const raid: Raid = {
  ...{ id: "r", serverId: "s", status: "open", startedAt: now, endedAt: null },
  ...{ pausedUntil: new Date(now.getTime() + 60_000), decidedById: null },
  joins: Array.from({ length: 400 }, (_, index) => ({
    ...{ id: String(index), raidId: "r", memberId: `60000000000000${index}`, joinedAt: now },
  })),
};

const read = (panel: ContainerBuilder) => JSON.stringify(panel.toJSON());

test("every page and form fits, however much is set up", () => {
  const missing = ["Manage Server for my role", "the Server Members Intent"];
  const panels = [
    protectionPanel(setup, missing),
    ...ruleKinds.map((kind) => rulePanel(kind, setup)),
    raidPanel(raid, setup),
    heldPanel("1", "the account is new", now),
  ].map(read);
  for (const panel of panels) {
    const texts = [...panel.matchAll(/"content":"([^"]*)"/g)].map(([, content = ""]) => content);
    expect(texts.join("").length).toBeLessThanOrEqual(4_000);
    expect(panel.match(/"type":\d+/g)?.length).toBeLessThanOrEqual(40);
  }
  const forms = ruleKinds.map((kind) => ruleForm(kind, setup.rules[kind].settings));
  for (const form of [...forms, sitesForm(setup.sites)]) {
    // `toJSON` refuses whatever Discord would refuse.
    expect(form.toJSON().components.length).toBeLessThanOrEqual(5);
  }
});

test("the message about a raid offers what makes sense at that moment", () => {
  expect(read(raidPanel(raid, setup))).toContain("Open the invites");
  const calm = read(raidPanel({ ...raid, pausedUntil: null }, setup));
  expect(calm).toContain("Pause the invites");
  const decided = { ...raid, status: "dismissed", pausedUntil: null, decidedById: "5" } as const;
  expect(read(raidPanel(decided, setup))).not.toContain('"custom_id"');
  const watching: Setup = {
    ...setup,
    rules: { ...setup.rules, raid: { ...setup.rules.raid, mode: "watch" } },
  };
  expect(read(raidPanel(raid, watching))).toContain("I only watch for now");
});

const written = {
  inGuild: () => true,
  system: false,
  webhookId: null,
  author: { bot: false },
  member: { id: "5", guild: { id: "s", ownerId: "1" }, roles: { cache: new Map([["r", {}]]) } },
  channel: { isThread: () => true, parentId: "forum" },
  channelId: "thread",
  id: "7",
  createdTimestamp: 1_000,
  content: "",
  messageSnapshots: [{ content: "forwarded text" }],
  attachments: [{ name: "a.png", size: 5 }],
  url: "https://discord.com/channels/s/thread/7",
};

test("forwarded text, files and threads are read, bots and webhooks aren't", () => {
  const post = (more: object) => readPost({ ...written, ...more } as unknown as Message);
  expect(post({})).toMatchObject({
    ...{ text: "forwarded text", files: ["a.png 5"], within: ["thread", "forum"] },
    author: { serverId: "s", userId: "5", roleIds: ["r"], ownsServer: false },
  });
  for (const other of [
    { author: { bot: true } },
    { webhookId: "1" },
    { system: true },
    { member: null },
    { inGuild: () => false },
  ]) {
    expect(post(other)).toBeUndefined();
  }
});
