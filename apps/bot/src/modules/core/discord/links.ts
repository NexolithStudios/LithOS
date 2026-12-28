import { link } from "../../../platform/discord/format.ts";
import { readLinks } from "../domain/links.ts";

/** The links of a project or the studio, in one line. */
export const links = (text: string) =>
  readLinks(text)
    .map(({ label, address }) => link(label, address))
    .join(" · ");
