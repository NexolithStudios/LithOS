import {
  ApplicationFlags,
  Client,
  Events,
  GatewayIntentBits,
  IntentsBitField,
  Routes,
  Status,
  type APIApplication,
} from "discord.js";
import type { Logger } from "../logging/createLogger.ts";
import type { ServiceStatus } from "../status/createStatusCheck.ts";

/** Discord refuses the whole connection when a bot asks for one of these and its switch is off. */
const SWITCHES = [
  {
    name: "Server Members Intent",
    intent: GatewayIntentBits.GuildMembers,
    on: ApplicationFlags.GatewayGuildMembers | ApplicationFlags.GatewayGuildMembersLimited,
  },
  {
    name: "Message Content Intent",
    intent: GatewayIntentBits.MessageContent,
    on: ApplicationFlags.GatewayMessageContent | ApplicationFlags.GatewayMessageContentLimited,
  },
] as const;

export type SwitchName = (typeof SWITCHES)[number]["name"];

export function createDiscordClient(logger: Logger): Client {
  const client = new Client({
    // Each stage adds what its features need. `connect` adds those that have a switch.
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.AutoModerationExecution,
    ],
    // Text from outside can never ping anyone unless a feature allows it.
    allowedMentions: { parse: [] },
  });

  client.on(Events.Error, (error) => {
    logger.error({ err: error }, "Discord error");
  });
  client.on(Events.Warn, (message) => {
    logger.warn({ message }, "Discord warning");
  });
  client.on(Events.ShardDisconnect, ({ code }) => {
    logger.warn({ code }, "disconnected from Discord");
  });
  client.on(Events.ShardReconnecting, () => {
    logger.info("reconnecting to Discord");
  });
  client.on(Events.ShardResume, () => {
    logger.info("connected to Discord again");
  });

  return client;
}

/** The switches that are off. They are in the Developer Portal, on the page Bot. */
export const switchesOff = (client: Client): SwitchName[] =>
  SWITCHES.filter(({ intent }) => !client.options.intents.has(intent)).map(({ name }) => name);

/** Connects with everything that is switched on. The rest of the bot works without it. */
export async function connect(client: Client, token: string, logger: Logger): Promise<void> {
  client.rest.setToken(token);
  const { flags } = (await client.rest.get(Routes.currentApplication())) as APIApplication;
  const available = SWITCHES.filter(({ on }) => (flags & on) !== 0).map(({ intent }) => intent);
  client.options.intents = new IntentsBitField(client.options.intents).add(available).freeze();
  const missing = switchesOff(client);
  if (missing.length > 0) {
    logger.warn(
      { missing },
      "some switches in the Developer Portal are off, so some rules can't work",
    );
  }
  await client.login(token);
}

export function discordStatus(client: Client): ServiceStatus {
  if (!client.isReady() || client.ws.status !== Status.Ready) return { up: false };
  // discord.js reports -1 until the first heartbeat is answered.
  return { up: true, latencyMs: client.ws.ping >= 0 ? Math.round(client.ws.ping) : null };
}
