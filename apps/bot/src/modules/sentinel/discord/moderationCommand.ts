import type { SlashCommandStringOption, SlashCommandUserOption } from "discord.js";
import { command } from "../../../platform/discord/command.ts";
import { MAX_POINTS, MAX_REASON, banLengths, lengths } from "../domain/cases.ts";

const HOUR_S = 60 * 60;

const memberOption = (option: SlashCommandUserOption) =>
  option.setName("member").setDescription("Who this is about").setRequired(true);

const reasonOption = (option: SlashCommandStringOption) =>
  option
    .setName("reason")
    .setDescription("Why. The member can read this")
    .setRequired(true)
    .setMaxLength(MAX_REASON);

const choices = (from: readonly { name: string; minutes: number }[]) =>
  from.map(({ name, minutes }) => ({ name, value: minutes }));

export const moderationCommand = command("moderation", "moderators", "Warn, time out, kick and ban")
  .addSubcommand((sub) =>
    sub
      .setName("warn")
      .setDescription("Give someone a warning")
      .addUserOption(memberOption)
      .addStringOption(reasonOption)
      .addIntegerOption((option) =>
        option
          .setName("points")
          .setDescription("How much it counts. Without this, 1")
          .setMinValue(1)
          .setMaxValue(MAX_POINTS),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("timeout")
      .setDescription("Stop someone from writing and talking for a while")
      .addUserOption(memberOption)
      .addIntegerOption((option) =>
        option
          .setName("length")
          .setDescription("For how long")
          .setRequired(true)
          .addChoices(choices(lengths)),
      )
      .addStringOption(reasonOption),
  )
  .addSubcommand((sub) =>
    sub
      .setName("kick")
      .setDescription("Remove someone. They can join again")
      .addUserOption(memberOption)
      .addStringOption(reasonOption),
  )
  .addSubcommand((sub) =>
    sub
      .setName("ban")
      .setDescription("Remove someone and keep them out")
      .addUserOption(memberOption)
      .addStringOption(reasonOption)
      .addIntegerOption((option) =>
        option
          .setName("length")
          .setDescription("For how long. Without this, there is no end")
          .addChoices(choices(banLengths)),
      )
      .addIntegerOption((option) =>
        option
          .setName("delete")
          .setDescription("Also delete what they wrote in the last")
          .addChoices(
            { name: "Hour", value: HOUR_S },
            { name: "Day", value: 24 * HOUR_S },
            { name: "Week", value: 7 * 24 * HOUR_S },
          ),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("unban")
      .setDescription("Let someone join again")
      .addStringOption((option) =>
        option
          .setName("member")
          .setDescription("Pick from the list, or paste a user ID")
          .setRequired(true)
          .setAutocomplete(true),
      )
      .addStringOption(reasonOption),
  )
  .addSubcommand((sub) =>
    sub
      .setName("purge")
      .setDescription("Delete the latest messages in this channel")
      .addIntegerOption((option) =>
        option
          .setName("count")
          .setDescription("How many. Pinned messages and those older than two weeks stay")
          .setRequired(true)
          .setMinValue(1)
          .setMaxValue(100),
      )
      .addStringOption(reasonOption)
      .addUserOption((option) => memberOption(option).setRequired(false)),
  )
  .addSubcommand((sub) =>
    sub
      .setName("case")
      .setDescription("Look at a case, or change it")
      .addIntegerOption((option) =>
        option.setName("number").setDescription("Its number").setRequired(true).setMinValue(1),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("history")
      .setDescription("See everything about a member")
      .addUserOption(memberOption),
  );
