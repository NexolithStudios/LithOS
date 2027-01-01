import { ContainerBuilder, SectionBuilder, ThumbnailBuilder } from "discord.js";
import { form, textField } from "../../../platform/discord/form.ts";
import { lines, plain, progressBar } from "../../../platform/discord/format.ts";
import { button, note, row, text } from "../../../platform/discord/panel.ts";
import { amount } from "../../../platform/words.ts";
import { xpFor, xpText } from "../domain/levels.ts";
import { work, workKinds } from "../domain/rules.ts";
import { MAX_BIO, type ProfileView } from "../services/createProfiles.ts";

export interface Person {
  readonly name: string;
  /** The address of their picture. */
  readonly picture: string;
}

/** What someone did for the studio, such as "3 accepted reports, 1 fixed bug". */
function describeWork(done: ProfileView["done"]): string {
  return workKinds
    .flatMap((kind) => {
      const count = done.get(kind);
      return count ? [amount(count, work[kind].one)] : [];
    })
    .join(", ");
}

export function profilePanel(view: ProfileView, { name, picture }: Person): ContainerBuilder {
  const { userId, xp, level, title, place, bio, teams, done, notes, isOwn, canClear } = view;
  const [start, end] = [xpFor(level), xpFor(level + 1)];
  const facts = [`**Level ${level}**`, title, xpText(xp), place && `#${place} here`];
  const worked = describeWork(done);
  const roles = teams.map(({ project, role }) => `${plain(project)} (${plain(role)})`).join(", ");

  const panel = new ContainerBuilder().addSectionComponents(
    new SectionBuilder()
      .addTextDisplayComponents(
        text(
          lines(
            `## ${plain(name)}`,
            facts.filter(Boolean).join(" · "),
            `${progressBar(xp - start, end - start)} ${xpText(end - xp)} to level ${level + 1}`,
            bio && `> ${plain(bio)}`,
          ),
        ),
      )
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(picture)),
  );
  const more = lines(
    worked && `**For the studio:** ${worked}`,
    roles && `**Teams:** ${roles}`,
    ...notes,
  );
  if (more) panel.addTextDisplayComponents(text(more));
  if (isOwn) {
    const label = bio ? "Change your text" : "Write about yourself";
    panel.addActionRowComponents(row(button("profile.edit", label)));
  }
  if (canClear) {
    panel.addActionRowComponents(row(button(`profile.clear:${userId}`, "Delete this text")));
  }
  return panel;
}

export const bioForm = (bio: string) =>
  form(
    "profile.edit",
    "About you",
    textField("bio", "Everyone can read this", { max: MAX_BIO, optional: true, value: bio }),
  );

export const levelPanel = (userId: string, level: number, title: string | undefined) =>
  note(`<@${userId}> reached **level ${level}**${title ? ` · ${plain(title)}` : ""}`);
