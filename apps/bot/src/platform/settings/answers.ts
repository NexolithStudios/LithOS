import { z } from "zod";
import { Refusal } from "../access/refusal.ts";

/** A whole number. Forms send everything as text, so this also reads on that is written out. */
export function count(name: string, min: number, max: number, preset: number) {
  const error = `${name}: a whole number from ${min} to ${max}.`;
  return z.coerce
    .number({ error })
    .int({ error })
    .min(min, { error })
    .max(max, { error })
    .default(preset);
}

/** Reads what was saved, or what someone filled in. Says what is wrong with the first bad value. */
export function read<Answers>(schema: z.ZodType<Answers>, values: unknown): Answers {
  const result = schema.safeParse(values);
  if (result.success) return result.data;
  throw new Refusal(result.error.issues[0]?.message ?? "I can't read that.");
}
