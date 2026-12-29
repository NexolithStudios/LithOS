import { z } from "zod";
import { count } from "../../../platform/settings/answers.ts";
import type { CreditKind } from "../../core/index.ts";

const MOST_XP = 1_000;
const MAX_TITLES = 20;

/** Work for the studio: what brings XP, and how a profile counts it. */
export const work: Readonly<Record<CreditKind, { readonly name: string; readonly one: string }>> = {
  report: { name: "The team accepts a report", one: "accepted report" },
  fix: { name: "A bug they reported gets fixed", one: "fixed bug" },
  idea: { name: "A suggestion of theirs ships", one: "shipped suggestion" },
  task: { name: "They finished a task", one: "finished task" },
  feedback: { name: "They give feedback on a test", one: "tested version" },
};

export const workKinds = Object.keys(work) as CreditKind[];

/** Reads titles that were written one per line: the level, then the name. */
function readTitles(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const lines = value.split("\n").filter((line) => line.trim() !== "");
  return lines.map((line) => {
    const [, level, name] = /^\s*(\d+)\s+(.+?)\s*$/.exec(line) ?? [];
    return { level: Number(level), name };
  });
}

const TITLE_ERROR = "Titles: one per line, the level first, like this: 5 Contributor";

const title = z.object({
  level: z.int({ error: TITLE_ERROR }).min(1, { error: TITLE_ERROR }),
  name: z.string({ error: TITLE_ERROR }).max(40, { error: "A title can have 40 cahracters." }),
});

/** What can be set. Values that were never set are filled in from here. */
export const xpRules = z.object({
  report: count("Accepted reports", 0, MOST_XP, 40),
  fix: count("Fixed bugs", 0, MOST_XP, 20),
  idea: count("Shipped suggestions", 0, MOST_XP, 60),
  task: count("Finished tasks", 0, MOST_XP, 50),
  feedback: count("Test feedback", 0, MOST_XP, 30),
  /** For one message, and for all message of a day. Work has to bring more than chatting. */
  chat: count("A message", 0, 100, 1),
  chatPerDay: count("A day", 0, MOST_XP, 10),
  titles: z
    .preprocess(
      readTitles,
      z
        .array(title)
        .max(MAX_TITLES, { error: `There can be ${MAX_TITLES} titles.` })
        .transform((titles) => titles.toSorted((a, b) => a.level - b.level)),
    )
    .default([
      { level: 1, name: "Newcomer" },
      { level: 5, name: "Contributor" },
      { level: 10, name: "Regular" },
      { level: 20, name: "Veteran" },
      { level: 35, name: "Cornerstone" },
      { level: 50, name: "Keystone" },
    ]),
});

export type XpRules = z.infer<typeof xpRules>;
