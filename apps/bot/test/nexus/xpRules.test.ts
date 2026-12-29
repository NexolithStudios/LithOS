import { afterAll, expect, test } from "vitest";
import { openNexus } from "../support/openNexus.ts";

const nexus = await openNexus("rules");
const { rules, owner, member, serverId } = nexus;
afterAll(nexus.close);

test("only administrators change the rules, and only to something that makes sense", async () => {
  await expect(rules.configure(member, { chat: "100" })).rejects.toThrow("change settings");
  await expect(rules.setChannel(member, "news")).rejects.toThrow("change settings");
  await expect(rules.setQuietChannels(member, [])).rejects.toThrow("change settings");
  await expect(rules.configure(owner, { task: "-5" })).rejects.toThrow("from 0 to 1000");
  await expect(rules.configure(owner, { task: "a lot" })).rejects.toThrow("Finished tasks:");
  await expect(rules.configure(owner, { titles: "Hero" })).rejects.toThrow("5 Contributor");
  await expect(rules.configure(owner, { titles: "0 Hero" })).rejects.toThrow("5 Contributor");
});

test("a change leaves everything else as it is", async () => {
  await rules.setQuietChannels(owner, ["memes"]);
  await rules.configure(owner, { titles: "10 Hero of the realm\n\n 2 Helper ", task: "75" });
  await rules.setChannel(owner, "news");
  await rules.configure(owner, { report: "35" });
  expect(await rules.load(serverId)).toMatchObject({
    ...{ task: 75, report: 35, fix: 20, channelId: "news", quietChannelIds: ["memes"] },
    titles: [
      { level: 2, name: "Helper" },
      { level: 10, name: "Hero of the realm" },
    ],
  });
  expect(await nexus.audit.latest(serverId, 1)).toMatchObject([
    { summary: "changed what brings XP", before: { rules: { report: 40 } } },
  ]);
});
