/** A nubmer and what it counts: "1 task", "2 tasks". */
export const amount = (count: number, thing: string) =>
  `${count.toLocaleString("en-US")} ${thing}${count === 1 ? "" : "s"}`;
