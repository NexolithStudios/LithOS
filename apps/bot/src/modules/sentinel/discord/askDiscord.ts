import { DiscordAPIError, RESTJSONErrorCodes, type Client, type Guild } from "discord.js";
import { Refusal } from "../../../platform/access/refusal.ts";

function isCode(error: unknown, code: RESTJSONErrorCodes): boolean {
  return error instanceof DiscordAPIError && error.code === code;
}

export function guildOf(discord: Client, serverId: string): Guild {
  const guild = discord.guilds.cache.get(serverId);
  if (!guild) throw new Error(`The bot isn't in server ${serverId}`);
  return guild;
}

/** Turns the answer that something doesn't exist into nothing. */
export async function ifExists<Result>(
  work: Promise<Result>,
  ...missing: RESTJSONErrorCodes[]
): Promise<Result | undefined> {
  return work.catch((error: unknown) => {
    if (missing.some((code) => isCode(error, code))) return undefined;
    throw error;
  });
}

/** Says it in words when Discord refuses. That happens when roles were moved a moment ago. */
export async function withPermission<Result>(work: Promise<Result>): Promise<Result> {
  return work.catch((error: unknown) => {
    if (!isCode(error, RESTJSONErrorCodes.MissingPermissions)) throw error;
    throw new Refusal("Discord didn't let me do that. Check my role in Server Settings, Roles.");
  });
}
