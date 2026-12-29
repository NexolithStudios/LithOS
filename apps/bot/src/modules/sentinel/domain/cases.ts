import { z } from "zod";
import { Refusal } from "../../../platform/access/refusal.ts";

/** What can be done to a member, with the words that people see. */
export const caseKinds = {
  warning: { name: "Warning", did: "warned", youGot: "You got a warning in" },
  timeout: { name: "Timeout", did: "timed out", youGot: "You were timed out in" },
  kick: { name: "Kick", did: "kicked", youGot: "You were kicked from" },
  ban: { name: "Ban", did: "banned", youGot: "You were banned from" },
} as const;

export type CaseKind = keyof typeof caseKinds;
export type CaseSource = "command" | "discord" | "escalation" | "rule";

/** How long something can last. Discord ends a timeout after 4 weeks at the latest. */
export const lengths = [
  { name: "10 minutes", minutes: 10 },
  { name: "1 hour", minutes: 60 },
  { name: "6 hours", minutes: 360 },
  { name: "1 day", minutes: 1_440 },
  { name: "3 days", minutes: 4_320 },
  { name: "1 week", minutes: 10_080 },
  { name: "4 weeks", minutes: 40_320 },
] as const;

export const banLengths = lengths.filter(({ minutes }) => minutes >= 1_440);

export interface Sanction {
  readonly kind: CaseKind;
  /** Nothing for a ban that has no end, and for warnings and kicks. */
  readonly minutes: number | null;
}

/** Everything that can happen by itself when someone has too many points. */
export const sanctions: readonly Sanction[] = [
  ...lengths.map(({ minutes }) => ({ kind: "timeout", minutes }) as const),
  { kind: "kick", minutes: null },
  ...banLengths.map(({ minutes }) => ({ kind: "ban", minutes }) as const),
  { kind: "ban", minutes: null },
];

export function describeSanction({ kind, minutes }: Sanction): string {
  const length = lengths.find((known) => known.minutes === minutes);
  return length ? `${caseKinds[kind].name} for ${length.name}` : caseKinds[kind].name;
}

/** The message that a case is about, the way it was when someone looked at it. */
export const evidence = z.object({ text: z.string(), link: z.string() });
export type Evidence = z.infer<typeof evidence>;

/** Fits into Discord's own audit log, which has room for 512 characters. */
export const MAX_REASON = 400;

export function requireReason(text: string): string {
  const reason = text.trim().slice(0, MAX_REASON);
  if (reason === "") throw new Refusal("Please give a reason.");
  return reason;
}

export const MAX_POINTS = 100;

export function requirePoints(points: number): number {
  if (Number.isInteger(points) && points >= 1 && points <= MAX_POINTS) return points;
  throw new Refusal(`Points go from 1 to ${MAX_POINTS}.`);
}
