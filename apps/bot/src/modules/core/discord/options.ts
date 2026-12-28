import type { AutocompleteInteraction, SlashCommandStringOption } from "discord.js";
import type { Permission } from "../../../platform/access/permissions.ts";
import { actorOf } from "../../../platform/discord/actorOf.ts";
import { choice } from "../../../platform/discord/command.ts";
import type { Choice } from "../../../platform/discord/feature.ts";
import { matching } from "../domain/matching.ts";
import type { Projects } from "../services/createProjects.ts";

export const projectOption = (option: SlashCommandStringOption) =>
  option
    .setName("project")
    .setDescription("Which project this is about")
    .setRequired(true)
    .setAutocomplete(true);

export const optionalProjectOption = (option: SlashCommandStringOption) =>
  projectOption(option).setRequired(false);

/** Suggests projects for the `project` option, but only those where the command will work. */
export async function suggestProjects(
  projects: Projects,
  { member, options }: AutocompleteInteraction<"cached">,
  permission: Permission,
): Promise<Choice[]> {
  const found = await projects.list(actorOf(member), permission);
  return matching(found, options.getFocused()).map(({ id, name }) => choice(name, id));
}
