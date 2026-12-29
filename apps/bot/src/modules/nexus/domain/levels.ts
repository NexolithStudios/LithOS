export interface Title {
  readonly level: number;
  readonly name: string;
}

/** The XP that a level takes in total: 100 for the first one, and 100 more for each one after it. */
export const xpFor = (level: number) => 50 * level * (level + 1);

/** The same the other way round. */
export const levelOf = (xp: number) => Math.floor((Math.sqrt(1 + xp / 12.5) - 1) / 2);

/** The title of someone on this level. Nothing below the first one. */
export const titleAt = (titles: readonly Title[], level: number) =>
  titles.findLast((title) => title.level <= level)?.name;

export const xpText = (xp: number) => `${xp.toLocaleString("en-US")} XP`;
