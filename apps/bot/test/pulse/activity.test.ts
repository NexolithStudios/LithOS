import { afterAll, expect, test } from "vitest";
import { createActivity } from "../../src/modules/pulse/services/createActivity.ts";
import { openCore } from "../support/openCore.ts";

const core = await openCore("activity");
const { client, owner, member, projects } = core;
afterAll(core.close);
const activity = createActivity(client, projects.directory);

async function connect(code: string) {
  const { id: projectId } = await core.addProject(code);
  const values = { projectId, githubId: code, fullName: `N/${code}` };
  const { id: repositoryId } = await client.orm.pulse.Repository.create(values);
  const add = (minute: number, kind: "push" | "build", state?: "passed" | "failed") =>
    client.orm.pulse.News.create({
      ...{ repositoryId, kind, key: `${minute}`, title: `${code} ${minute}`, author: "austin" },
      ...{ url: "https://github.com", happenedAt: new Date(Date.UTC(2026, 11, 26, 17, minute)) },
      ...(state ? { state } : {}),
    });
  return { projectId, add };
}

test("everyone sees the repositories and news of the projects they may see", async () => {
  expect(await activity.view(member, null)).toEqual({ repositories: [], latest: [] });
  const open = await connect("ACTA");
  const hidden = await connect("ACTB");
  await projects.setAnnounced(owner, hidden.projectId, false);
  await open.add(1, "push");
  await open.add(2, "build", "failed");
  await open.add(4, "push");
  await open.add(3, "build", "passed");
  await hidden.add(5, "build", "failed");

  const seen = await activity.view(member, null);
  expect(seen.repositories).toMatchObject([{ fullName: "N/ACTA", build: { state: "passed" } }]);
  expect(seen.latest.map(({ title }) => title)).toEqual(["ACTA 4", "ACTA 1"]);
  expect((await activity.view(owner, null)).repositories).toHaveLength(2);
  expect((await activity.view(owner, "ACTB")).repositories).toMatchObject([{ fullName: "N/ACTB" }]);
  await expect(activity.view(member, "ACTB")).rejects.toThrow("can't find that project");

  expect(await activity.latestBuild(open.projectId)).toBe("passed");
  expect(await activity.latestBuild(hidden.projectId)).toBe("failed");
});
