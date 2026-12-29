import type { Actor } from "../../../platform/access/actor.ts";
import type { FilterKind, RuleMode, RuleSettings } from "../domain/rules.ts";

export interface MessagePlace {
  readonly channelId: string;
  readonly messageId: string;
}

/** Everything that Discord's AutoMod has to know to carry out a rule. */
export type Filter = {
  [Kind in FilterKind]: { readonly kind: Kind; readonly settings: RuleSettings[Kind] };
}[FilterKind] & {
  readonly mode: RuleMode;
  /** Where Discord writes down what it found. */
  readonly channelId: string | null;
  readonly skippedChannelIds: readonly string[];
  readonly skippedRoleIds: readonly string[];
};

/**
 * What the automatic rules ask Discord to do. The services only know this list, so tests don't need
 * Discord.
 */
export interface Guard {
  /** The bot, for everything that nobody asked for. */
  self(serverId: string): Actor;
  /** Fine when some of them are already gone. */
  remove(messages: readonly MessagePlace[]): Promise<void>;
  giveRole(serverId: string, memberId: string, roleId: string, reason: string): Promise<void>;
  /** Fine when they don't have it, or when they left. */
  takeRole(serverId: string, memberId: string, roleId: string, reason: string): Promise<void>;
  /** Nobody can join until then. Without a date, the invites work again. */
  pauseInvites(serverId: string, until: Date | null): Promise<void>;
  /** Whether an invite is for another server. Not if it doesn't work anymore. */
  leadsElsewhere(serverId: string, inviteCode: string): Promise<boolean>;
  /** Makes Discord do what the filter says. Returns the ID of its rule there, if there is one. */
  applyFilter(serverId: string, filter: Filter, knownId: string | null): Promise<string | null>;
}
