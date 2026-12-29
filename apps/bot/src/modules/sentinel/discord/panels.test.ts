import { ComponentType, type ContainerBuilder } from "discord.js";
import { expect, test } from "vitest";
import type { Case } from "../services/createCaseBook.ts";
import { caseCard, historyPanel } from "./casePanels.ts";
import { noticePanel, ownCasesPanel } from "./memberPanels.ts";
import { sentinelPanel } from "./settingsPanel.ts";

const at = new Date("2026-12-28T12:00:00Z");
/** Every character of this needs an escape, which makes it twice as long. */
const nasty = (length: number) => "*".repeat(length);
const event = { id: "e", caseId: "c", actorId: "mod", entryId: null, before: null, createdAt: at };
const found: Case = {
  ...{ id: "c", serverId: "s", number: 57, kind: "ban", status: "active", source: "command" },
  rule: null,
  ...{ memberId: "ada", memberName: nasty(32), moderatorId: "mod", reason: nasty(400) },
  ...{ points: 0, expiresAt: at, told: true, createdAt: at, closedAt: null },
  evidence: { text: nasty(4_000), link: "https://discord.com/channels/1/2/3" },
  events: Array.from({ length: 20 }, () => ({ ...event, summary: "did it", after: nasty(400) })),
  appeal: {
    ...{ id: "a", caseId: "c", text: nasty(1_500), status: "waiting", createdAt: at },
    ...{ reviewerId: null, answer: null, decidedAt: null },
  },
};

/** All text of a panel, and how many parts it has. */
function read(panel: ContainerBuilder) {
  const parts = JSON.stringify(panel.toJSON()).match(/"type":\d+/g) ?? [];
  const texts = panel
    .toJSON()
    .components.flatMap((part) => (part.type === ComponentType.TextDisplay ? [part.content] : []));
  return { content: texts.join("\n"), parts: parts.length };
}

test("the longest case still fits into a message", () => {
  const cases = Array.from({ length: 40 }, () => found);
  const steps = Array.from({ length: 10 }, (_, index) => {
    const step = { id: String(index), serverId: "s", points: 100, days: 365 };
    return { ...step, kind: "timeout", minutes: 40_320 } as const;
  });
  const panels = [
    caseCard(found),
    noticePanel(found, "Nexolith"),
    historyPanel("ada", cases),
    ownCasesPanel(cases, () => nasty(100)),
    sentinelPanel({ channelId: "5", steps }, ["Ban Members"]),
  ];
  for (const panel of panels) {
    expect(read(panel).content.length).toBeLessThanOrEqual(4_000);
    expect(read(panel).parts).toBeLessThanOrEqual(40);
  }
});

test("links that members wrote can't hide where they go", () => {
  const evidence = { text: "[free nitro](https://evil.example)", link: "https://discord.com" };
  const { content } = read(caseCard({ ...found, evidence }));
  expect(content).toContain("\\[free nitro\\](https://evil.example)");
});

test("the member doesn't get to see who the moderator was", () => {
  const { content } = read(noticePanel({ ...found, appeal: null }, "Nexolith"));
  expect(content).toContain("You were banned from Nexolith");
  expect(content).not.toContain("mod");
});
