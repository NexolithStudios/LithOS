import { ApplicationFlags, GatewayIntentBits } from "discord.js";
import { pino } from "pino";
import { expect, test, vi } from "vitest";
import { connect, createDiscordClient, switchesOff } from "./createDiscordClient.ts";

const silent = pino({ level: "silent" });

/** Connects as an application with these switches, without really reaching Discord. */
async function connectWith(flags: number) {
  const client = createDiscordClient(silent);
  vi.spyOn(client.rest, "get").mockResolvedValue({ flags });
  const login = vi.spyOn(client, "login").mockResolvedValue("");
  await connect(client, "token", silent);
  expect(login).toHaveBeenCalledWith("token");
  return client;
}

test("the bot only asks for what is switched on, because Discord refuses everything else", async () => {
  const none = await connectWith(0);
  expect(switchesOff(none)).toEqual(["Server Members Intent", "Message Content Intent"]);
  expect(none.options.intents.has(GatewayIntentBits.Guilds)).toBe(true);

  const one = await connectWith(ApplicationFlags.GatewayMessageContentLimited);
  expect(switchesOff(one)).toEqual(["Server Members Intent"]);
  expect(one.options.intents.has(GatewayIntentBits.MessageContent)).toBe(true);

  // Bots in more than 100 servers have other flags for the same switches.
  const { GatewayGuildMembers, GatewayMessageContent } = ApplicationFlags;
  expect(switchesOff(await connectWith(GatewayGuildMembers | GatewayMessageContent))).toEqual([]);
});
