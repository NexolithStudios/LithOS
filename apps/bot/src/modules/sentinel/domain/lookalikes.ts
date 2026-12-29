import { domainToUnicode } from "node:url";

/** Sites that scammers like to imitate, with every address that really belongs to them. */
const GENUINE = [
  ...["discord.com", "discord.gg", "discord.gift", "discord.new", "discord.dev", "discord.media"],
  ...["discordapp.com", "discordapp.net", "discordstatus.com"],
  ...["steamcommunity.com", "steampowered.com"],
  ...["github.com", "github.io", "github.dev", "github.blog"],
  ...["curseforge.com", "modrinth.com", "minecraft.net", "minecraft.wiki"],
];

/** Characters that are mistaken for a letter. The second half are Cyrillic. */
const LOOKS_LIKE: Readonly<Record<string, string>> = {
  ...{ "0": "o", "1": "l", "3": "e", "4": "a", "5": "s" },
  ...{ а: "a", с: "c", ԁ: "d", е: "e", һ: "h", і: "i", к: "k", м: "m", о: "o", р: "p" },
  ...{ ѕ: "s", т: "t", у: "y", х: "x" },
};

const readable = (name: string) =>
  name.replace(/./gu, (character) => LOOKS_LIKE[character] ?? character).replaceAll("rn", "m");

/** How many letters have to change, swap places, appear or go to get from one name to the other. */
function distance(from: string, to: string): number {
  const rows: number[][] = [Array.from({ length: to.length + 1 }, (_, column) => column)];
  const cost = (row: number, column: number) => rows[row]?.[column] ?? Infinity;
  for (let row = 1; row <= from.length; row += 1) {
    rows.push([row]);
    for (let column = 1; column <= to.length; column += 1) {
      const same = from[row - 1] === to[column - 1];
      const swapped = from[row - 1] === to[column - 2] && from[row - 2] === to[column - 1];
      rows[row]?.push(
        Math.min(
          cost(row - 1, column) + 1,
          cost(row, column - 1) + 1,
          cost(row - 1, column - 1) + (same ? 0 : 1),
          swapped ? cost(row - 2, column - 2) + 1 : Infinity,
        ),
      );
    }
  }
  return cost(from.length, to.length);
}

export const belongsTo = (host: string, domain: string) =>
  host === domain || host.endsWith(`.${domain}`);

/** The well-known site that a text talks about, if any. */
export const knownSiteIn = (text: string) =>
  GENUINE.find((domain) => text.toLowerCase().includes(domain));

/** The site that a host pretends to be: `dlscord.com`, `discord.com.example.org`, `steam...`. */
export function imitates(host: string): string | undefined {
  if (GENUINE.some((domain) => belongsTo(host, domain))) return undefined;
  const inFront = GENUINE.find((domain) => `.${host}`.includes(`.${domain}.`));
  if (inFront) return inFront;

  const names = domainToUnicode(host).split(".").slice(0, -1);
  return GENUINE.find((domain) => {
    const [genuine = ""] = domain.split(".");
    const mostlySame = genuine.length >= 10 ? 2 : 1;
    // `discord.js.org` is fine: what counts for the exact name is the part that someone can buy.
    return names.some((name) =>
      name === genuine ? name === names.at(-1) : distance(readable(name), genuine) <= mostlySame,
    );
  });
}
