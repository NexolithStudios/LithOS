import { expect, test } from "vitest";
import { invitesIn, linkProblem, requireSite } from "./links.ts";
import { describePenalty, readSettings, ruleKinds, rules, sanctionOf } from "./rules.ts";
import { createSpamDetector } from "./spam.ts";

const limits = { messages: 5, seconds: 10, copies: 3 };

/** Sends messages one after the other and says what the last one completes. */
function send(count: number, message: (index: number) => Partial<Record<string, unknown>>) {
  const look = createSpamDetector();
  return Array.from({ length: count }, (_, index) => {
    const {
      channelId = "1",
      at = index * 1_000,
      text = `number ${index}`,
      files = [],
    } = message(index) as { channelId?: string; at?: number; text?: string; files?: string[] };
    return look("ada", { channelId, messageId: String(index), at }, { text, files }, limits);
  }).at(-1);
}

test("many messages at once are spam, the same number over a longer time isn't", () => {
  expect(send(4, () => ({}))).toBeUndefined();
  const run = send(5, () => ({}));
  expect(run).toMatchObject({ reason: "5 messages within 10 seconds" });
  expect(run?.messages).toHaveLength(5);
  expect(send(20, (index) => ({ at: index * 3_000 }))).toBeUndefined();
});

test("copies are found across channels, whatever else is written in between", () => {
  const run = send(5, (index) => ({
    channelId: String(index),
    at: index * 12_000,
    text: index % 2 === 0 ? "Free  Nitro for EVERYONE" : `something else ${index}`,
  }));
  expect(run?.reason).toBe("the same message 3 times within a minute, in 3 channels");
  expect(run?.messages.map(({ messageId }) => messageId)).toEqual(["0", "2", "4"]);
});

test("short answers aren't copies, the same pictures are", () => {
  expect(send(4, (index) => ({ at: index * 12_000, text: "yes" }))).toBeUndefined();
  const files = ["casino.png 48123"];
  expect(send(3, (index) => ({ at: index * 12_000, text: "", files }))?.reason).toContain(
    "3 times",
  );
});

test("counting starts again after a run", () => {
  expect(send(9, () => ({}))).toBeUndefined();
  expect(send(10, () => ({}))?.messages).toHaveLength(5);
});

const sites = { blocked: ["bad.example", "shop.example/ads"], allowed: ["ok.bad.example"] };
const check = (text: string) => linkProblem(text, sites, true);

test("blocked sites cover their subdomains, and the allowed list wins", () => {
  expect(check("look: https://www.bad.example/x")).toBe(
    "a link to bad.example, which is blocked here",
  );
  expect(check("https://cdn.BAD.example")).toContain("bad.example");
  expect(check("https://shop.example/ads/1")).toContain("shop.example/ads");
  for (const fine of [
    "https://ok.bad.example/page",
    "https://notbad.example",
    "https://shop.example/adsense",
    "bad.example without a link",
  ]) {
    expect(check(fine)).toBeUndefined();
  }
});

test("names that only look like a known site are found", () => {
  for (const [address, original] of [
    ["https://dlscord.com/gift", "discord.com"],
    ["https://disc0rd.gift", "discord.com"],
    ["https://discord.com.free.example/nitro", "discord.com"],
    ["https://steamcomrnunity.com/id/x", "steamcommunity.com"],
    ["https://stearncommunity.ru", "steamcommunity.com"],
    ["https://dіscord.com", "discord.com"],
    ["https://currseforge.com/mod", "curseforge.com"],
  ] as const) {
    expect(check(address)).toContain(`only looks like ${original}`);
  }
  for (const address of [
    "https://discord.com/channels/1/2",
    "https://cdn.discordapp.com/a.png",
    "https://discord.js.org",
    "https://discordjs.guide",
    "https://disboard.org/server/1",
    "https://store.steampowered.com",
    "https://steamdb.info",
    "https://gitlab.com/a",
    "https://nexolith.github.io/docs",
    "https://raw.githubusercontent.com/a/b",
    "https://files.minecraftforge.net",
    "https://www.youtube.com/watch?v=1",
    "https://docs.oracle.com",
  ]) {
    expect(check(address)).toBeUndefined();
  }
  expect(linkProblem("https://dlscord.com", sites, false)).toBeUndefined();
});

test("a link can't say one address and lead to another", () => {
  expect(check("[https://github.com/a](https://evil.example/a)")).toBe(
    "a link that says github.com, but leads to evil.example",
  );
  expect(check("[steamcommunity.com/gift/50](https://evil.example)")).toContain("says steam");
  for (const fine of [
    "[discord.js](https://discord.js.org)",
    "[README.md](https://github.com/a/b/blob/main/README.md)",
    "[https://example.org](https://docs.example.org/start)",
    "[our site](https://example.org)",
  ]) {
    expect(check(fine)).toBeUndefined();
  }
});

test("invites are found with and without https, except allowed ones", () => {
  const text =
    "discord.gg/abc https://discord.com/invite/DEF http://discord.gg/abc discord.gg/ours";
  expect(invitesIn(text, { blocked: [], allowed: ["discord.gg/ours"] })).toEqual(["abc", "DEF"]);
  expect(invitesIn("https://discord.com/channels/1/2/3", sites)).toEqual([]);
});

test("addresses in a list are read the way people write them", () => {
  expect(requireSite("https://www.Example.com/")).toBe("example.com");
  expect(requireSite("example.com/Shop/")).toBe("example.com/Shop");
  for (const wrong of ["example", "two words.com", "", "https://"]) {
    expect(() => requireSite(wrong)).toThrow("isn't an address");
  }
});

test("settings have defaults, and read both saved values and forms", () => {
  for (const kind of ruleKinds) expect(readSettings(kind, {})).toBeDefined();
  expect(readSettings("links", { invites: "no", points: "2", minutes: "0" })).toEqual({
    invites: false,
    disguised: true,
    points: 2,
    minutes: 0,
  });
  expect(readSettings("words", { words: "one\n two,\n\n*three*" }).words).toEqual([
    "one",
    "two",
    "*three*",
  ]);
  expect(readSettings("words", { words: ["saved"] }).words).toEqual(["saved"]);
  expect(() => readSettings("spam", { messages: "2" })).toThrow("from 3 to 50");
  expect(readSettings("raid", { joins: "2" }).joins).toBe(2);
  expect(() => readSettings("raid", { hours: "25" })).toThrow("from 1 to 24");
  expect(() => readSettings("raid", { hours: "soon" })).toThrow("from 1 to 24");
  expect(() => readSettings("words", { words: "x".repeat(61) })).toThrow("60 characters");
  expect(() => readSettings("words", { words: "fine\n**" })).toThrow("every message");
});

test("a rule says what it does", () => {
  expect(sanctionOf({ points: 0, minutes: 0 })).toBeUndefined();
  expect(describePenalty({ points: 3, minutes: 60 })).toBe("a timeout for 1 hour with 3 points");
  expect(describePenalty({ points: 1, minutes: 0 })).toBe("a warning with 1 point");
  expect(rules.spam.does(readSettings("spam", {}))).toBe(
    "I delete the messages, and they get a timeout for 1 hour with 3 points",
  );
  expect(rules.suspected.does(readSettings("suspected", {}))).toBe("Discord blocks the message");
});
