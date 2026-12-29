import { Refusal } from "../../../platform/access/refusal.ts";
import { belongsTo, imitates, knownSiteIn } from "./lookalikes.ts";

/** Sites that a server blocks or always allows, such as `example.com` or `discord.gg/nexolith`. */
export interface Sites {
  readonly blocked: readonly string[];
  readonly allowed: readonly string[];
}

const MAX_SITE = 100;
const ADDRESS = /https?:\/\/[^\s<>"')\]]+/gi;
/** A link with a text of its own: `[text](address)`. */
const MASKED = /\[([^\]]+)\]\(\s*<?(https?:\/\/[^\s<>)]+)/gi;
/** Discord also turns these into an invite when "https://" is missing. */
const INVITE = /(?:discord(?:app)?\.com\/invite|discord\.gg)\/([\w-]+)/gi;

/** The address without the parts that make no difference, such as `example.com/page`. */
function shortAddress(address: string): string | undefined {
  if (!URL.canParse(address)) return undefined;
  const { hostname, pathname } = new URL(address);
  return hostname.replace(/^www\./, "").replace(/\.$/, "") + pathname.replace(/\/+$/, "");
}

const hostOf = (address: string) => address.split("/")[0] ?? "";

/** An entry covers its subdomains and everything below its path. */
function covers(site: string, address: string): boolean {
  const [, ...path] = site.split("/");
  const [, ...rest] = address.split("/");
  return (
    belongsTo(hostOf(address), hostOf(site)) && path.every((part, index) => part === rest[index])
  );
}

/** Reads what someone typed into a list. */
export function requireSite(typed: string): string {
  const address = shortAddress(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
  if (address?.includes(".") && address.length <= MAX_SITE && !/\s/.test(typed)) return address;
  throw new Refusal(`“${typed.slice(0, 60)}” isn't an address. Write it like example.com.`);
}

/** What is wrong with the links in a text. The allowed list always wins. */
export function linkProblem(text: string, sites: Sites, disguised: boolean): string | undefined {
  const allowed = (address: string) => sites.allowed.some((site) => covers(site, address));

  for (const [address] of text.matchAll(ADDRESS)) {
    const short = shortAddress(address);
    if (!short || allowed(short)) continue;
    const blocked = sites.blocked.find((site) => covers(site, short));
    if (blocked) return `a link to ${blocked}, which is blocked here`;
    const original = disguised && imitates(hostOf(short));
    if (original) return `a link to ${hostOf(short)}, which only looks like ${original}`;
  }

  for (const [, label = "", address = ""] of disguised ? text.matchAll(MASKED) : []) {
    const short = shortAddress(address);
    if (!short || allowed(short)) continue;
    const written = shortAddress(/https?:\/\/\S+/i.exec(label)?.[0] ?? "");
    const says = written ? hostOf(written) : knownSiteIn(label);
    const leadsTo = hostOf(short);
    if (says && !belongsTo(leadsTo, says) && !belongsTo(says, leadsTo)) {
      return `a link that says ${says}, but leads to ${leadsTo}`;
    }
  }
  return undefined;
}

/** The codes of all invites in a text, without those that are allowed. */
export function invitesIn(text: string, { allowed }: Sites): string[] {
  const codes = [...text.matchAll(INVITE)].map(([, code = ""]) => code);
  return [...new Set(codes)].filter(
    (code) => !allowed.some((site) => covers(site, `discord.gg/${code}`)),
  );
}
