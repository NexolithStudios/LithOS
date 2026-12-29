import { z } from "zod";
import { Refusal } from "../../../platform/access/refusal.ts";
import { MAX_POINTS, describeSanction, type Sanction } from "./cases.ts";

/** What a rule does when it finds something. */
export const ruleModes = {
  off: "Off",
  watch: "Only watch",
  enforce: "Enforce",
} as const;

export type RuleMode = keyof typeof ruleModes;

const LONGEST_WORD = 60;
const MAX_WORDS = 1_000;
const FOUR_WEEKS = 40_320;

/** Forms send everything as text, so these also read a number or an answer that is written out. */
function count(name: string, min: number, max: number, preset: number) {
  const error = `${name}: a whole number from ${min} to ${max}.`;
  return z.coerce
    .number({ error })
    .int({ error })
    .min(min, { error })
    .max(max, { error })
    .default(preset);
}

const yesOrNo = (preset: boolean) =>
  z
    .union([z.boolean(), z.enum(["yes", "no"]).transform((answer) => answer === "yes")])
    .default(preset);

/** What the member gets. Zero minutes means no timeout. */
const penalty = (points: number, minutes: number) => ({
  points: count("Points", 0, MAX_POINTS, points),
  minutes: count("Minutes", 0, FOUR_WEEKS, minutes),
});

export const splitList = (text: string) =>
  text
    .split(/[\n,]/)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");

const word = z
  .string()
  .max(LONGEST_WORD, { error: `A word can have ${LONGEST_WORD} characters.` })
  // In Discord's lists, a star stands for anything.
  .regex(/[^*\s]/, { error: "A star alone would block every message." });

const wordList = z
  .preprocess(
    (value) => (typeof value === "string" ? splitList(value) : value),
    z.array(word).max(MAX_WORDS, { error: `There can be ${MAX_WORDS} words.` }),
  )
  .default([]);

/** Discord's own lists. Each one includes those before it. */
export const wordLists = {
  slurs: "Slurs",
  sexual: "Slurs and sexual words",
  swearing: "Slurs, sexual words and swear words",
} as const;

/** What can be set for each rule. Values that were never set are filled in from here. */
const schemas = {
  spam: z.object({
    messages: count("Messages", 3, 50, 8),
    seconds: count("Seconds", 2, 60, 10),
    copies: count("Copies", 2, 20, 4),
    ...penalty(3, 60),
  }),
  links: z.object({ invites: yesOrNo(true), disguised: yesOrNo(true), ...penalty(1, 0) }),
  gate: z.object({ days: count("Days", 1, 365, 7), kick: yesOrNo(false) }),
  raid: z.object({
    joins: count("People", 2, 200, 10),
    seconds: count("Seconds", 5, 600, 60),
    hours: count("Hours", 1, 24, 1),
    /** Gets a ping when a raid starts. */
    roleId: z.string().nullable().default(null),
  }),
  words: z.object({ words: wordList, ...penalty(0, 0) }),
  flagged: z.object({
    list: z.enum(["slurs", "sexual", "swearing"]).default("slurs"),
    ...penalty(0, 0),
  }),
  mentions: z.object({ limit: count("Mentions", 1, 50, 8), ...penalty(1, 0) }),
  suspected: z.object(penalty(0, 0)),
};

export type RuleKind = keyof typeof schemas;
export type RuleSettings = { readonly [Kind in RuleKind]: z.infer<(typeof schemas)[Kind]> };

/** One of the rules, the way it is set up. */
export interface Rule<Kind extends RuleKind> {
  readonly mode: RuleMode;
  readonly settings: RuleSettings[Kind];
}

/** Reads what was saved, or what someone filled in. */
export function readSettings<Kind extends RuleKind>(
  kind: Kind,
  saved: unknown,
): RuleSettings[Kind] {
  const known: { readonly [Each in RuleKind]: z.ZodType<RuleSettings[Each]> } = schemas;
  const result = known[kind].safeParse(saved);
  if (result.success) return result.data;
  throw new Refusal(result.error.issues[0]?.message ?? "I can't read that.");
}

/** Discord's AutoMod carries these out, because it stops a message before anyone sees it. */
export const filterKinds = ["words", "flagged", "mentions", "suspected"] as const;
export type FilterKind = (typeof filterKinds)[number];

export const isFilter = (kind: RuleKind): kind is FilterKind =>
  filterKinds.some((known) => known === kind);

export interface Penalty {
  readonly points: number;
  readonly minutes: number;
}

/** What a member gets. Nothing when there are neither points nor a timeout. */
export function sanctionOf({ points, minutes }: Penalty): Sanction | undefined {
  if (minutes > 0) return { kind: "timeout", minutes };
  return points > 0 ? { kind: "warning", minutes: null } : undefined;
}

export const amount = (count: number, thing: string) =>
  `${count} ${thing}${count === 1 ? "" : "s"}`;

/** Completes "They get ...". */
export function describePenalty(penalty: Penalty): string | undefined {
  const sanction = sanctionOf(penalty);
  if (!sanction) return undefined;
  const points = penalty.points > 0 ? ` with ${amount(penalty.points, "point")}` : "";
  return `a ${describeSanction(sanction).toLowerCase()}${points}`;
}

const andPenalty = (what: string, penalty: Penalty) => {
  const given = describePenalty(penalty);
  return given ? `${what}, and they get ${given}` : what;
};

interface Description<Kind extends RuleKind> {
  readonly name: string;
  readonly about: string;
  readonly finds: (settings: RuleSettings[Kind]) => string;
  /** What happens then, when it is enforced. */
  readonly does: (settings: RuleSettings[Kind]) => string;
}

/** The words that people see. */
export const rules: { readonly [Kind in RuleKind]: Description<Kind> } = {
  spam: {
    name: "Spam",
    about: "Too many messages at once, or the same message again and again, also across channels.",
    finds: ({ messages, seconds, copies }) =>
      `${messages} messages within ${seconds} seconds, or the same message ${copies} times within a minute`,
    does: (settings) => andPenalty("I delete the messages", settings),
  },
  links: {
    name: "Links",
    about: "Links to sites that you block, and links that hide where they go. I never open them.",
    finds: ({ invites, disguised }) =>
      [
        "blocked sites",
        invites && "invites to other servers",
        disguised && "sites that pretend to be Discord, Steam, GitHub and the like",
      ]
        .filter(Boolean)
        .join(", "),
    does: (settings) => andPenalty("I delete the message", settings),
  },
  gate: {
    name: "Young accounts",
    about: "People often make new accounts to get around a ban, or for spam.",
    finds: ({ days }) => `accounts that are younger than ${amount(days, "day")} when they join`,
    does: ({ kick }) =>
      kick
        ? "I kick them. They can join again when their account is old enough"
        : "They get the holding role until their account is old enough, or until staff let them in",
  },
  raid: {
    name: "Raids",
    about: "Many people join within a short time, mostly to cause trouble.",
    finds: ({ joins, seconds }) => `${joins} people joining within ${seconds} seconds`,
    does: ({ hours }) =>
      `I pause the invites for ${amount(hours, "hour")}. Whoever joins gets the holding role`,
  },
  words: {
    name: "Blocked words",
    about: "Words that nobody should use here.",
    finds: ({ words }) => (words.length > 0 ? amount(words.length, "word") : "no words yet"),
    does: (settings) => andPenalty("Discord blocks the message", settings),
  },
  flagged: {
    name: "Insults",
    about: "Discord's own lists of words that hurt people.",
    finds: ({ list }) => wordLists[list].toLowerCase(),
    does: (settings) => andPenalty("Discord blocks the message", settings),
  },
  mentions: {
    name: "Mass mentions",
    about: "Messages that ping a lot of people.",
    finds: ({ limit }) => `more than ${amount(limit, "mention")} in one message`,
    does: (settings) => andPenalty("Discord blocks the message", settings),
  },
  suspected: {
    name: "Suspected spam",
    about: "Discord compares messages with spam from other servers.",
    finds: () => "whatever Discord takes for spam",
    does: (settings) => andPenalty("Discord blocks the message", settings),
  },
};

export const ruleKinds = Object.keys(rules) as RuleKind[];

/** What a rule looks for and what it does, with its current settings. */
export function describeRule<Kind extends RuleKind>(kind: Kind, settings: RuleSettings[Kind]) {
  const { finds, does } = rules[kind];
  return { finds: finds(settings), does: does(settings) };
}
