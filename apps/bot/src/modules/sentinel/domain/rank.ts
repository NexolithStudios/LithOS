import type { CaseKind } from "./cases.ts";

export interface Standing {
  readonly userId: string;
  /** The position of their highest role. The owner of the server is above every role. */
  readonly rank: number;
}

/** What decides whether something can be done to a member. */
export interface Situation {
  readonly actor: Standing;
  readonly bot: Standing & { readonly can: readonly CaseKind[] };
  /** Missing when they aren't in the server. */
  readonly member?: (Standing & { readonly isAdministrator: boolean }) | undefined;
}

/** People can only act on members below them, and the bot can't go beyond its own role. */
export function rankProblem({ actor, bot, member }: Situation): string | undefined {
  if (!member) return undefined;
  if (member.userId === actor.userId) return "You can't do that to yourself.";
  if (member.userId === bot.userId) return "I can't do that to myself.";
  if (member.rank === Infinity) return "Nobody can do that to the owner of the server.";
  if (member.rank >= actor.rank) return "Their highest role has to be below yours.";
  if (member.rank >= bot.rank) {
    return "Their highest role has to be below mine. Move my role up in Server Settings, Roles.";
  }
  return undefined;
}

/** Why something can't be done to a member. Nothing when it can. */
export function obstacle(kind: CaseKind, situation: Situation): string | undefined {
  const { bot, member } = situation;
  if (!member && kind !== "ban") return "They aren't in this server.";
  if (kind === "timeout" && member?.isAdministrator) {
    return "Discord doesn't allow timeouts for administrators.";
  }
  if (!bot.can.includes(kind)) {
    return `My role doesn't have the permission for a ${kind}. An administrator can add it in Server Settings, Roles.`;
  }
  return rankProblem(situation);
}
