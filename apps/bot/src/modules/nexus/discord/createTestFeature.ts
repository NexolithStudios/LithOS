import {
  AttachmentBuilder,
  ButtonStyle,
  EmbedBuilder,
  escapeMarkdown,
  MessageFlags,
  type ChatInputCommandInteraction,
} from "discord.js";
import { Refusal } from "../../../platform/access/refusal.ts";
import { command } from "../../../platform/discord/command.ts";
import type { Feature } from "../../../platform/discord/feature.ts";
import { form, textField } from "../../../platform/discord/form.ts";
import { asMessage, button, note, picker, row, shorten } from "../../../platform/discord/panel.ts";
import type { GetStatus, ServiceStatus } from "../../../platform/status/createStatusCheck.ts";

import type { DatabaseClient } from "../../../platform/database/createDatabase.ts";
import type { JobQueue } from "../../../platform/jobs/createJobQueue.ts";
import type { AuditLog } from "../../../platform/audit/createAuditLog.ts";
import { levelOf, xpFor } from "../domain/levels.ts";
import { announceLevel } from "../services/jobs.ts";

const EPHEMERAL = MessageFlags.Ephemeral;
const NO_MENTIONS = { parse: [] };

type TestInteraction = ChatInputCommandInteraction<"cached">;
interface TestContext {
  readonly interaction: TestInteraction;
  readonly getStatus: GetStatus;
}

interface TestResult {
  readonly ok: boolean;
  readonly details: string;
}

interface Diagnostic {
  readonly description: string;
  run(context: TestContext): TestResult | Promise<TestResult>;
}

interface InteractiveTest {
  readonly description: string;
  readonly confirm?: true;
  run(context: TestContext): Promise<void>;
}

const pass = (details: string): TestResult => ({ ok: true, details });
const fail = (details: string): TestResult => ({ ok: false, details });

function service(status: ServiceStatus): string {
  if (!status.up) return "Offline";
  return status.latencyMs === null ? "Online" : `Online (${status.latencyMs} ms)`;
}

// Add a diagnostic here to include it automatically in /test all and autocomplete.
const diagnostics: Readonly<Record<string, Diagnostic>> = {
  ping: {
    description: "Discord gateway and bot latency",
    run: ({ interaction }) => {
      const ping = interaction.client.ws.ping;
      return ping >= 0 ? pass(`${ping} ms`) : fail("No heartbeat measurement yet.");
    },
  },
  services: {
    description: "Database, Discord, version and backup status",
    async run({ getStatus }) {
      const status = await getStatus();
      const backup =
        status.lastBackup === undefined
          ? "Disabled or unavailable"
          : status.lastBackup === null
            ? "No recent backup"
            : status.lastBackup.toISOString();

      const details = [
        `Version: ${status.version}`,
        `Discord: ${service(status.discord)}`,
        `Database: ${service(status.database)}`,
        `Last backup: ${backup}`,
      ].join("\n");

      return status.discord.up && status.database.up ? pass(details) : fail(details);
    },
  },
  runtime: {
    description: "Node.js, process uptime and memory consumption",
    run: () => {
      const memory = process.memoryUsage();
      const mib = (bytes: number) => (bytes / 1024 ** 2).toFixed(1);
      return pass(
        [
          `Node.js: ${process.version}`,
          `Uptime: ${Math.floor(process.uptime())} seconds`,
          `RSS: ${mib(memory.rss)} MiB`,
          `Heap: ${mib(memory.heapUsed)} / ${mib(memory.heapTotal)} MiB`,
        ].join("\n"),
      );
    },
  },
  guild: {
    description: "Inspect the current guild and Discord caches",
    run: ({ interaction }) =>
      pass(
        [
          `Guild: ${escapeMarkdown(interaction.guild.name)} (${interaction.guildId})`,
          `Members: ${interaction.guild.memberCount}`,
          `Cached members: ${interaction.guild.members.cache.size}`,
          `Cached channels: ${interaction.guild.channels.cache.size}`,
          `Cached roles: ${interaction.guild.roles.cache.size}`,
        ].join("\n"),
      ),
  },
  permissions: {
    description: "Inspect the bot's effective permissions in this channel",
    run: ({ interaction }) =>
      interaction.appPermissions
        ? pass(interaction.appPermissions.toArray().join(", ") || "None")
        : fail("Discord did not supply channel permissions."),
  },
  options: {
    description: "Verify optional string, user, role and channel resolution",
    run: ({ interaction }) =>
      pass(
        [
          `Text: ${escapeMarkdown(interaction.options.getString("text") ?? "(none)")}`,
          `User ID: ${interaction.options.getUser("user")?.id ?? "(none)"}`,
          `Role ID: ${interaction.options.getRole("role")?.id ?? "(none)"}`,
          `Channel ID: ${interaction.options.getChannel("channel")?.id ?? "(none)"}`,
          `Confirmation: ${interaction.options.getBoolean("confirm") ?? false}`,
        ].join("\n"),
      ),
  },
};

// Add tests that send their own responses here. The command checks the role and
// any required confirmation before calling run. A modal must reply immediately.
const interactive: Readonly<Record<string, InteractiveTest>> = {
  embed: {
    description: "Render a standard Discord embed",
    async run({ interaction }) {
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle("LithOS Embed Test")
            .setDescription("If this appears correctly, embeds are working.")
            .addFields(
              { name: "Field A", value: "Inline field", inline: true },
              { name: "Field B", value: "Inline field", inline: true },
            )
            .setTimestamp(),
        ],
        flags: EPHEMERAL,
        allowedMentions: NO_MENTIONS,
      });
    },
  },
  components: {
    description: "Render Components V2, buttons and a string select menu",
    async run({ interaction }) {
      const panel = note(
        "## LithOS Component Test\nTry each control below.",
      ).addActionRowComponents(
        row(
          button("lithos-test.button:primary", "Primary", ButtonStyle.Primary),
          button("lithos-test.button:success", "Success", ButtonStyle.Success),
          button("lithos-test.button:secondary", "Secondary", ButtonStyle.Secondary),
          button("lithos-test.button:danger", "Danger", ButtonStyle.Danger),
          button("lithos-test.open-modal", "Open modal"),
        ),
        row(
          picker("lithos-test.select", "Choose an option", [
            { label: "Option A", value: "a" },
            { label: "Option B", value: "b" },
            { label: "Option C", value: "c" },
          ]),
        ),
      );

      await interaction.reply({
        ...asMessage(panel),
        flags: MessageFlags.IsComponentsV2 | EPHEMERAL,
        allowedMentions: NO_MENTIONS,
      });
    },
  },
  modal: {
    description: "Open a modal and test form submission",
    async run({ interaction }) {
      await interaction.showModal(testModal());
    },
  },
  attachment: {
    description: "Generate and send a small text attachment",
    async run({ interaction }) {
      await interaction.reply({
        content: "Attachment test.",
        files: [
          new AttachmentBuilder(Buffer.from("LithOS attachment test\n", "utf8"), {
            name: "lithos-test.txt",
          }),
        ],
        flags: EPHEMERAL,
        allowedMentions: NO_MENTIONS,
      });
    },
  },
  deferred: {
    description: "Test deferReply, editReply and followUp",
    async run({ interaction }) {
      const started = performance.now();
      await interaction.deferReply({ flags: EPHEMERAL });
      await interaction.editReply({
        content: `Deferred response succeeded in ${Math.round(performance.now() - started)} ms.`,
        allowedMentions: NO_MENTIONS,
      });
      await interaction.followUp({
        content: "Follow-up response succeeded.",
        flags: EPHEMERAL,
        allowedMentions: NO_MENTIONS,
      });
    },
  },
  message: {
    description: "Send, edit, fetch and delete a temporary public test message",
    confirm: true,
    async run({ interaction }) {
      const channel = interaction.channel;
      if (!channel?.isSendable()) throw new Refusal("This channel cannot receive messages.");

      await interaction.deferReply({ flags: EPHEMERAL });
      const started = performance.now();

      const message = await channel.send({
        content: "LithOS temporary message test.",
        allowedMentions: NO_MENTIONS,
      });

      try {
        await message.edit({
          content: "LithOS temporary message test (edited).",
          allowedMentions: NO_MENTIONS,
        });
        await message.fetch(true);
      } finally {
        await message.delete();
      }

      await interaction.editReply({
        content: `Message send, edit, fetch and delete succeeded in ${Math.round(performance.now() - started)} ms.`,
        allowedMentions: NO_MENTIONS,
      });
    },
  },
  error: {
    description: "Trigger the existing LithOS error handler and logging",
    confirm: true,
    async run() {
      throw new Error("Intentional LithOS developer test failure");
    },
  },
};

const MAX_XP = 2_147_483_647; // PostgreSQL int4
const MAX_LEVEL = levelOf(MAX_XP);
const TEST_REFERENCE = "lithos.test.adjustment";

type LevelAction =
  | "get-xp"
  | "get-level"
  | "add-xp"
  | "remove-xp"
  | "set-xp"
  | "reset-xp"
  | "add-level"
  | "remove-level"
  | "set-level"
  | "reset-level"
  | "level-up";

interface TestLeveling {
  readonly client: DatabaseClient;
  readonly queue: JobQueue;
  readonly audit: AuditLog;
}

const levelActions = {
  "get-xp": "Inspect a member's XP, test XP and level",
  "get-level": "Inspect a member's level and progress",
  "add-xp": "Grant additional test XP",
  "remove-xp": "Remove test XP (preserves earned XP)",
  "set-xp": "Set total XP (cannot go below earned XP)",
  "reset-xp": "Remove all test XP",
  "add-level": "Increase the member's displayed level",
  "remove-level": "Decrease the displayed level, preserving earned XP",
  "set-level": "Set the displayed level",
  "reset-level": "Remove all test XP and restore the earned level",
  "level-up": "Advance one level and queue a real level announcement",
} as const satisfies Record<LevelAction, string>;

function requestedXp(
  action: LevelAction,
  xp: number,
  earned: number,
  amount: number | null,
): number {
  const level = levelOf(xp);
  const required = () => {
    if (amount === null) throw new Refusal("Provide an amount.");
    return amount;
  };
  const positive = () => {
    const value = required();
    if (value < 1) throw new Refusal("Amount must be at least 1.");
    return value;
  };
  const atLevel = (target: number) => {
    if (target > MAX_LEVEL) throw new Refusal(`Maximum representable level is ${MAX_LEVEL}.`);
    if (target < levelOf(earned)) {
      throw new Refusal(
        `Level cannot be lower than earned level ${levelOf(earned)}. Use a fresh test account.`,
      );
    }
    return Math.max(earned, xpFor(target));
  };

  let target: number;
  switch (action) {
    case "add-xp":
      target = xp + positive();
      break;
    case "remove-xp":
      target = Math.max(earned, xp - positive());
      break;
    case "set-xp":
      target = required();
      break;
    case "reset-xp":
    case "reset-level":
      target = earned;
      break;
    case "add-level":
      target = atLevel(level + positive());
      break;
    case "remove-level":
      target = atLevel(Math.max(levelOf(earned), level - positive()));
      break;
    case "set-level":
      target = atLevel(required());
      break;
    case "level-up":
      target = atLevel(level + 1);
      break;
    case "get-xp":
    case "get-level":
      return xp;
  }

  if (!Number.isSafeInteger(target) || target > MAX_XP) {
    throw new Refusal(`XP cannot exceed ${MAX_XP.toLocaleString("en-US")}.`);
  }
  if (target < earned) {
    throw new Refusal(`Cannot set XP below ${earned} earned XP. Use a fresh test account.`);
  }
  return target;
}

async function runLevelTest(
  interaction: TestInteraction,
  action: LevelAction,
  { client, queue, audit }: TestLeveling,
): Promise<void> {
  const isRead = action === "get-xp" || action === "get-level";
  const user = interaction.options.getUser("user") ?? interaction.user;
  const amount = interaction.options.getInteger("amount");
  const serverId = interaction.guildId;
  const userId = user.id;

  if (!isRead && !interaction.options.getBoolean("confirm")) {
    throw new Refusal("This changes real XP and leaderboards. Run with confirm: True.");
  }
  if (user.bot) throw new Refusal("Choose a human guild member.");
  await interaction.deferReply({ flags: EPHEMERAL });
  await interaction.guild.members.fetch(userId);

  const key = { serverId, userId, source: "chat", reference: TEST_REFERENCE } as const;

  if (isRead) {
    const result = await client.transaction(async (tx) => {
      const { Profile, XpEntry } = tx.orm.nexus;
      const profile = await Profile.where({ serverId, userId }).forUpdate().first();
      const entry = await XpEntry.first(key);
      const xp = profile?.xp ?? 0;
      const testXp = entry && entry.takenBackAt === null ? entry.amount : 0;
      return { xp, testXp, highest: profile?.level ?? 0 };
    });
    const level = levelOf(result.xp);
    await interaction.editReply({
      content: [
        `**Nexus profile for <@${userId}>**`,
        `XP: ${result.xp} | Level: ${level}`,
        `Earned XP: ${result.xp - result.testXp} | Test XP: ${result.testXp}`,
        `Highest announced level: ${result.highest}`,
        `Next level: ${level === MAX_LEVEL ? "maximum" : `${xpFor(level + 1) - result.xp} XP remaining`}`,
      ].join("\n"),
      allowedMentions: NO_MENTIONS,
    });
    return;
  }

  const actor = {
    serverId,
    userId: interaction.user.id,
    roleIds: [...interaction.member.roles.cache.keys()],
    ownsServer: interaction.guild.ownerId === interaction.user.id,
  };

  // Same profile lock and transaction boundary as createLedger. A tagged
  // chat entry deliberately avoids colliding with real date-based chat awards
  // or work references. Nexus currently has no manual-adjustment XP source.
  const result = await audit.change(actor, async (tx, record) => {
    const { Profile, XpEntry } = tx.orm.nexus;
    await Profile.createAndCount([{ serverId, userId }], {
      onConflict: "skip",
      conflictOn: ["serverId", "userId"],
    });
    const profile = await Profile.where({ serverId, userId }).forUpdate().firstOrThrow();
    const entry = await XpEntry.first(key);
    const previousTestXp = entry && entry.takenBackAt === null ? entry.amount : 0;
    const earned = profile.xp - previousTestXp;
    if (earned < 0) throw new Refusal("The XP ledger is inconsistent. No changes were made.");

    const xp = requestedXp(action, profile.xp, earned, amount);
    const testXp = xp - earned;
    const level = levelOf(xp);
    const beforeLevel = levelOf(profile.xp);
    const highest = Math.max(profile.level, level);

    if (testXp !== previousTestXp) {
      const values = { amount: testXp, takenBackAt: testXp === 0 ? new Date() : null };
      await XpEntry.upsert({
        create: { ...key, ...values },
        update: values,
        conflictOn: ["serverId", "userId", "source", "reference"],
      });
    }

    if (xp !== profile.xp || highest !== profile.level) {
      await Profile.where({ id: profile.id }).updateFirst({ xp, level: highest });
    }

    // Normal Nexus behavior: announce new high-water levels only. The explicit
    // level-up test can also exercise the announcement handler after lowering XP.
    const announced = highest > profile.level || action === "level-up";
    if (announced) {
      await queue.enqueue(tx, announceLevel, { serverId, userId, level });
    }

    record({
      action: `test.${action}`,
      summary: `ran ${action} on <@${userId}>`,
      before: {
        userId,
        xp: profile.xp,
        level: beforeLevel,
        testXp: previousTestXp,
        highest: profile.level,
      },
      after: { userId, xp, level, testXp, highest, announced },
    });

    return { beforeXp: profile.xp, beforeLevel, xp, level, earned, testXp, announced, highest };
  });

  await interaction.editReply({
    content: [
      `**${action} succeeded for <@${userId}>**`,
      `XP: ${result.beforeXp} → ${result.xp}`,
      `Level: ${result.beforeLevel} → ${result.level}`,
      `Earned XP: ${result.earned} | Test XP: ${result.testXp}`,
      `Highest announced level: ${result.highest}`,
      result.announced
        ? "Level announcement queued (requires a configured channel)."
        : "No level announcement queued.",
    ].join("\n"),
    allowedMentions: NO_MENTIONS,
  });
}

function testModal() {
  return form(
    "lithos-test.modal",
    "LithOS Modal Test",
    textField("value", "Enter test text (not secrets)", { max: 500 }),
  );
}

function own<T>(registry: Readonly<Record<string, T>>, name: string): T | undefined {
  return Object.hasOwn(registry, name) ? registry[name] : undefined;
}

function testChoices() {
  return [
    { name: "all", description: "Run every non-interactive diagnostic" },
    ...Object.entries(diagnostics).map(([name, test]) => ({ name, ...test })),
    ...Object.entries(interactive).map(([name, test]) => ({ name, ...test })),
    ...Object.entries(levelActions).map(([name, description]) => ({ name, description })),
  ];
}

async function runDiagnostic(
  name: string,
  test: Diagnostic,
  context: TestContext,
): Promise<string> {
  const started = performance.now();
  let result: TestResult;

  try {
    result = await test.run(context);
  } catch {
    // Keep internal exception messages (which can include credentials) out of Discord.
    result = fail("Unexpected diagnostic failure. Check the underlying service.");
  }

  const elapsed = Math.round(performance.now() - started);
  return `**${result.ok ? "PASS" : "FAIL"} · ${name}** (${elapsed} ms)\n${result.details}`;
}

export function createTestFeature(
  roleId: string | undefined,
  getStatus: GetStatus,
  leveling: TestLeveling,
): Feature {
  // Missing/invalid IDs fail closed. @everyone is never accepted as the test role.
  const validRole = roleId !== undefined && /^\d{17,20}$/.test(roleId) ? roleId : undefined;

  const hasAccess = (interaction: {
    readonly guildId: string;
    readonly member: { readonly roles: { readonly cache: { has(id: string): boolean } } };
  }): boolean =>
    validRole !== undefined &&
    validRole !== interaction.guildId &&
    interaction.member.roles.cache.has(validRole);

  const requireAccess = (interaction: Parameters<typeof hasAccess>[0]): void => {
    if (!hasAccess(interaction)) throw new Refusal("You do not have the required test role.");
  };

  const data = command("test", "everyone", "Run LithOS developer tests")
    .addStringOption((option) =>
      option
        .setName("action")
        .setDescription("The test to run (or all)")
        .setAutocomplete(true)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option.setName("text").setDescription("Optional test text").setMaxLength(500),
    )
    .addUserOption((option) => option.setName("user").setDescription("Optional test user"))
    .addRoleOption((option) => option.setName("role").setDescription("Optional test role"))
    .addChannelOption((option) => option.setName("channel").setDescription("Optional test channel"))
    .addIntegerOption((option) =>
      option
        .setName("amount")
        .setDescription("XP or level amount")
        .setMinValue(0)
        .setMaxValue(MAX_XP),
    )
    .addBooleanOption((option) =>
      option.setName("confirm").setDescription("Confirm a test with side effects"),
    );

  return {
    commands: [
      {
        data,
        async autocomplete(interaction) {
          if (!hasAccess(interaction)) return [];
          const query = interaction.options.getFocused().toLowerCase();
          return testChoices()
            .filter(({ name, description }) =>
              `${name} ${description}`.toLowerCase().includes(query),
            )
            .slice(0, 25)
            .map(({ name, description }) => ({
              name: shorten(`${name} — ${description}`, 100),
              value: name,
            }));
        },
        async execute(interaction) {
          requireAccess(interaction);
          const action = interaction.options.getString("action", true).trim().toLowerCase();
          const context: TestContext = { interaction, getStatus };
          if (Object.hasOwn(levelActions, action)) {
            await runLevelTest(interaction, action as LevelAction, leveling);
            return;
          }
          const manual = own(interactive, action);

          if (manual) {
            if (manual.confirm && !interaction.options.getBoolean("confirm")) {
              throw new Refusal("Run this test with confirm: True.");
            }
            await manual.run(context);
            return;
          }

          const diagnostic = own(diagnostics, action);
          const selected =
            action === "all"
              ? Object.entries(diagnostics)
              : diagnostic
                ? ([[action, diagnostic]] as const)
                : [];

          if (selected.length === 0) {
            throw new Refusal("Unknown test. Use autocomplete to pick a registered test.");
          }

          await interaction.deferReply({ flags: EPHEMERAL });
          const results = await Promise.all(
            selected.map(([name, test]) => runDiagnostic(name, test, context)),
          );
          const report = results.join("\n\n");

          if (report.length > 2000) {
            await interaction.editReply({
              content: "Diagnostic results are attached.",
              files: [
                new AttachmentBuilder(Buffer.from(report, "utf8"), {
                  name: "lithos-diagnostics.txt",
                }),
              ],
              allowedMentions: NO_MENTIONS,
            });
          } else {
            await interaction.editReply({ content: report, allowedMentions: NO_MENTIONS });
          }
        },
      },
    ],
    components: [
      {
        id: "lithos-test.button",
        async execute(interaction, style) {
          requireAccess(interaction);
          if (!interaction.isButton()) throw new Refusal("Expected a button.");
          await interaction.reply({
            content: `Button received: ${escapeMarkdown(style ?? "unknown")}`,
            flags: EPHEMERAL,
            allowedMentions: NO_MENTIONS,
          });
        },
      },
      {
        id: "lithos-test.select",
        async execute(interaction) {
          requireAccess(interaction);
          if (!interaction.isStringSelectMenu()) throw new Refusal("Expected a select menu.");
          await interaction.reply({
            content: `Selected: ${escapeMarkdown(interaction.values.join(", "))}`,
            flags: EPHEMERAL,
            allowedMentions: NO_MENTIONS,
          });
        },
      },
      {
        id: "lithos-test.open-modal",
        async execute(interaction) {
          requireAccess(interaction);
          if (!interaction.isButton()) throw new Refusal("Expected a button.");
          await interaction.showModal(testModal());
        },
      },
    ],
    forms: [
      {
        id: "lithos-test.modal",
        async execute(interaction) {
          requireAccess(interaction);
          const value = interaction.fields.getTextInputValue("value");
          await interaction.reply({
            content: `Modal submission received: ${escapeMarkdown(value)}`,
            flags: EPHEMERAL,
            allowedMentions: NO_MENTIONS,
          });
        },
      },
    ],
  };
}
