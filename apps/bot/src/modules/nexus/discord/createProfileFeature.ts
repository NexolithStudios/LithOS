import type { GuildMember } from "discord.js";
import { Refusal } from "../../../platform/access/refusal.ts";
import { actorOf } from "../../../platform/discord/actorOf.ts";
import { answer, save } from "../../../platform/discord/answer.ts";
import { command } from "../../../platform/discord/command.ts";
import type { Feature } from "../../../platform/discord/feature.ts";
import type { Profiles } from "../services/createProfiles.ts";
import { bioForm, profilePanel } from "./profilePanel.ts";

export function createProfileFeature(profiles: Profiles): Feature {
  /** What `viewer` sees about `member`. */
  async function panel(viewer: GuildMember, member: GuildMember) {
    const view = await profiles.view(actorOf(viewer), member.id);
    const picture = member.displayAvatarURL({ size: 128 });
    return profilePanel(view, { name: member.displayName, picture });
  }

  return {
    commands: [
      {
        data: command("profile", "everyone", "Level, XP and work for the studio").addUserOption(
          (option) => option.setName("member").setDescription("Leave this out to see your own"),
        ),
        async execute(interaction) {
          const { member, options } = interaction;
          const chosen = options.getUser("member") ? options.getMember("member") : member;
          if (!chosen) throw new Refusal("They aren't in this server.");
          if (chosen.user.bot) throw new Refusal("Bots have no profile.");
          await answer(interaction, () => panel(member, chosen));
        },
      },
    ],
    components: [
      {
        id: "profile.edit",
        async execute(interaction) {
          const actor = actorOf(interaction.member);
          const { bio } = await profiles.view(actor, actor.userId);
          await interaction.showModal(bioForm(bio));
        },
      },
      {
        id: "profile.clear",
        async execute(interaction, userId = "") {
          const { member, guild } = interaction;
          await save(
            interaction,
            () => profiles.setBio(actorOf(member), userId, ""),
            async () => panel(member, await guild.members.fetch(userId)),
          );
        },
      },
    ],
    forms: [
      {
        id: "profile.edit",
        async execute(interaction) {
          const { member, fields } = interaction;
          const bio = fields.getTextInputValue("bio");
          await save(
            interaction,
            () => profiles.setBio(actorOf(member), member.id, bio),
            () => panel(member, member),
          );
        },
      },
    ],
  };
}
