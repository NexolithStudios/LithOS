import type { Sanction } from "./cases.ts";

const DAY_MS = 24 * 60 * 60_000;

/** What happens to someone who has this many points from the last days. */
export interface Step extends Sanction {
  readonly points: number;
  readonly days: number;
}

export interface Warning {
  readonly points: number;
  readonly createdAt: Date;
}

/**
 * The step that a new warning reaches, or the strictest when it reaches several. Steps that were
 * reached earlier don't count, so nobody is punished twice for the same points.
 */
export function stepReached(
  steps: readonly Step[],
  earlier: readonly Warning[],
  latest: Warning,
): Step | undefined {
  const reached = steps.filter(({ points, days }) => {
    const since = latest.createdAt.getTime() - days * DAY_MS;
    const before = earlier
      .filter(({ createdAt }) => createdAt.getTime() >= since)
      .reduce((sum, warning) => sum + warning.points, 0);
    return before < points && before + latest.points >= points;
  });
  return reached.toSorted((a, b) => b.points - a.points)[0];
}
