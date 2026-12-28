import { ContainerBuilder } from "discord.js";
import type { ProjectDirectory } from "../../../platform/access/projectDirectory.ts";
import { actorOf } from "../../../platform/discord/actorOf.ts";
import { answer } from "../../../platform/discord/answer.ts";
import type { Feature } from "../../../platform/discord/feature.ts";
import { shorten, text } from "../../../platform/discord/panel.ts";
import { ago, lines, link } from "../../../platform/discord/format.ts";
import { choice, command } from "../../../platform/discord/command.ts";
import { optionalProjectOption } from "../../core/index.ts";
import type { Activity, ActivityView } from "../services/createActivity.ts";
import { safe } from "./newsCard.ts";

const nameOf = (repository: { fullName: string }) => safe(repository.fullName.split("/")[1] ?? "");

export function activityPanel({ repositories, latest }: ActivityView): ContainerBuilder {
  const panel = new ContainerBuilder();
  if (repositories.length === 0) {
    return panel.addTextDisplayComponents(text("No GitHub repository is connected yet."));
  }
  const state = repositories.map((repository) => {
    const { fullName, version, build } = repository;
    const name = link(nameOf(repository), `https://github.com/${fullName}`);
    const last = build && `${link(safe(build.title), build.url)} ${build.state}`;
    return [`**${name}**`, version, last].filter(Boolean).join(" · ");
  });
  const news = latest.map((found) => {
    const about = `${link(safe(found.title), found.url)}${found.state ? ` ${found.state}` : ""}`;
    const more = [nameOf(found.repository), safe(found.author), ago(found.happenedAt)];
    return `- ${about}\n  -# ${more.join(" · ")}`;
  });
  return panel.addTextDisplayComponents(
    text(shorten(lines("## GitHub", ...state), 1_500)),
    text(shorten(lines("**Latest**", ...news), 2_500)),
  );
}

/** `/github activity` shows everyone what is going on. */
export function createGitHubFeature(projects: ProjectDirectory, activity: Activity): Feature {
  return {
    commands: [
      {
        data: command("github", "everyone", "What happens on GitHub").addSubcommand((subcommand) =>
          subcommand
            .setName("activity")
            .setDescription("Shows the repositories, their builds and the latest changes")
            .addStringOption(optionalProjectOption),
        ),
        async execute(interaction) {
          const reference = interaction.options.getString("project");
          await answer(interaction, async () =>
            activityPanel(await activity.view(actorOf(interaction.member), reference)),
          );
        },
        async autocomplete({ member, options }) {
          const found = await projects.search(actorOf(member), options.getFocused());
          return found.map(({ id, name }) => choice(name, id));
        },
      },
    ],
  };
}
