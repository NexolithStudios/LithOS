import { ChannelSelectMenuBuilder, ChannelType, ContainerBuilder } from "discord.js";
import { lines } from "../../../platform/discord/format.ts";
import { form, pickField, textField } from "../../../platform/discord/form.ts";
import { button, picker, row, text } from "../../../platform/discord/panel.ts";
import { describeSanction, sanctions } from "../domain/cases.ts";
import { describeStep, type SettingsView } from "../services/createSentinelSettings.ts";

/** `missing` are the names of permissions that the bot's role should have. */
export function sentinelPanel(view: SettingsView, missing: readonly string[]): ContainerBuilder {
  const { channelId, steps } = view;
  const channel = new ChannelSelectMenuBuilder()
    .setCustomId("sentinel.channel")
    .setPlaceholder("Nowhere")
    .setChannelTypes(ChannelType.GuildText)
    .setMinValues(0);
  if (channelId) channel.setDefaultChannels(channelId);

  const panel = new ContainerBuilder()
    .addTextDisplayComponents(
      text(
        lines(
          "## Moderation",
          missing.length > 0 &&
            `**My role still needs:** ${missing.join(", ")}. You can add them in Server Settings, Roles.`,
          "**Channel**: cases and appeals are posted here. Only staff should see it.",
        ),
      ),
    )
    .addActionRowComponents(row(channel))
    .addTextDisplayComponents(
      text(
        lines(
          "**Steps**: what happens by itself when someone's points add up.",
          ...steps.map((step) => `- ${describeStep(step)}`),
          steps.length === 0 && "None yet, so points are only counted.",
        ),
      ),
    );
  if (steps.length > 0) {
    const options = steps.map((step) => ({ value: step.id, label: describeStep(step) }));
    panel.addActionRowComponents(row(picker("sentinel.removeStep", "Remove a step", options)));
  }
  return panel.addActionRowComponents(
    row(button("sentinel.addStep", "Add a step"), button("settings.open", "Back")),
  );
}

export const stepForm = () =>
  form(
    "sentinel.step",
    "Add a step",
    textField("points", "How many points", { max: 3, value: "3" }),
    textField("days", "Within how many days", { max: 3, value: "30" }),
    pickField(
      "sanction",
      "What happens then",
      sanctions.map(describeSanction).map((words) => ({ value: words, label: words })),
    ),
  );
