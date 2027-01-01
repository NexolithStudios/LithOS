import { afterAll, expect, test } from "vitest";
import { createChat } from "../../src/modules/nexus/services/createChat.ts";
import type { Post } from "../../src/platform/discord/readPost.ts";
import { openNexus } from "../support/openNexus.ts";

const nexus = await openNexus("chat");
const { rules, ledger, owner, xpOf } = nexus;
afterAll(nexus.close);

/** Every one of these is like a bot that just started. */
const openChat = () => createChat(rules, ledger);

const MINUTE_MS = 60_000;
const at = (minutes: number, day = "2027-01-31") =>
  Date.parse(`${day}T10:00:00Z`) + minutes * MINUTE_MS;

const post = (userId: string, text: string, when: number, more: Partial<Post> = {}): Post => ({
  ...{ author: nexus.actor(userId), channelId: "general", messageId: "1", text, at: when },
  ...{ within: ["general"], files: [], link: "https://discord.com" },
  ...more,
});

test("a day of spam brings no more than the daily cap", async () => {
  const chat = openChat();
  const day = Array.from({ length: 12 * 60 }, (_, minute) =>
    post("spammer", `Something new ${minute}`, at(minute - 600)),
  );
  for (const message of day) await chat.wrote(message);
  expect(await xpOf("spammer")).toBe(10);

  // A restart forgets what people wrote, but not what they got.
  const restarted = openChat();
  await restarted.wrote(post("spammer", "Hello again", at(200)));
  expect(await xpOf("spammer")).toBe(10);
  await restarted.wrote(post("spammer", "A new day", at(0, "2027-02-01")));
  expect(await xpOf("spammer")).toBe(11);
});

test("only one message a minute counts", async () => {
  const chat = openChat();
  const burst = Array.from({ length: 20 }, (_, index) => post("quick", `Hi ${index}`, at(0)));
  await Promise.all(burst.map((message) => chat.wrote(message)));
  expect(await xpOf("quick")).toBe(1);
  await chat.wrote(post("quick", "One more", at(0.9)));
  expect(await xpOf("quick")).toBe(1);
  await chat.wrote(post("quick", "And another", at(1)));
  expect(await xpOf("quick")).toBe(2);
});

test("saying the same thing again brings nothing", async () => {
  const chat = openChat();
  await chat.wrote(post("parrot", "Good morning!", at(0)));
  await chat.wrote(post("parrot", "good   MORNING", at(2)));
  await chat.wrote(post("parrot", "Good morning...", at(4)));
  expect(await xpOf("parrot")).toBe(1);
  await chat.wrote(post("parrot", "", at(6), { files: ["boss.png 200"] }));
  await chat.wrote(post("parrot", "", at(8), { files: ["boss.png 200"] }));
  expect(await xpOf("parrot")).toBe(2);
});

test("two bots at once, as during an update, don't pay double beyond the cap", async () => {
  await rules.configure(owner, { chat: "5", chatPerDay: "8" });
  const bots = [openChat(), openChat(), openChat()];
  await Promise.all(bots.map((bot) => bot.wrote(post("twin", "Hello", at(0)))));
  expect(await xpOf("twin")).toBe(8);
  await rules.configure(owner, { chat: "1", chatPerDay: "10" });
});

test("messages bring nothing in quiet channels, or when that is switched off", async () => {
  const chat = openChat();
  await rules.setQuietChannels(owner, ["memes"]);
  await chat.wrote(post("quiet", "In a thread", at(0), { within: ["thread", "memes"] }));
  expect(await xpOf("quiet")).toBe(0);
  await chat.wrote(post("quiet", "In general", at(1)));
  expect(await xpOf("quiet")).toBe(1);
  await rules.configure(owner, { chat: "0" });
  await chat.wrote(post("quiet", "Nothing anymore", at(2)));
  expect(await xpOf("quiet")).toBe(1);
});
