import { expect, test } from "vitest";
import { readEvent } from "./readEvent.ts";

const repository = { id: 7, full_name: "N/Mod", private: false, default_branch: "main" };
const user = { login: "grace" };
const push = {
  ...{ repository, ref: "refs/heads/main", after: "b2", pusher: { name: "austin" } },
  ...{ compare: "https://github.com", head_commit: { timestamp: "2026-12-26T12:00:00-05:00" } },
  commits: [
    { id: "a1", url: "https://github.com/1", message: "Add a boss\n\nHe is big." },
    { id: "b2", url: "https://github.com/2", message: "Fix the boss" },
  ],
};

test("a push names its branch and commits", () => {
  expect(readEvent("push", push)).toMatchObject({
    onMain: true,
    repository: { githubId: "7", fullName: "N/Mod" },
    news: {
      ...{ kind: "push", key: "main:b2", title: "2 commits", author: "austin", branch: "main" },
      happenedAt: new Date("2026-12-26T17:00:00Z"),
      commits: [{ title: "Add a boss" }, { title: "Fix the boss" }],
    },
  });
  const other = readEvent("push", { ...push, ref: "refs/heads/feature/pets" });
  expect(other).toMatchObject({ onMain: false, news: { branch: "feature/pets" } });
});

test("tags, deleted branches and private repositories are no news", () => {
  expect(readEvent("push", { ...push, ref: "refs/tags/v1" })).toBeUndefined();
  expect(readEvent("push", { ...push, head_commit: null, commits: [] })).toBeUndefined();
  const secret = { ...repository, private: true };
  expect(readEvent("push", { ...push, repository: secret })).toBeUndefined();
  expect(readEvent("star", { repository })).toBeUndefined();
});

test("a build says how it went", () => {
  const run = {
    ...{ id: 5, name: "Build", run_number: 12, html_url: "https://github.com/run", actor: user },
    ...{ head_branch: "main", head_sha: "b2", updated_at: "2026-12-26T17:01:00Z" },
  };
  const stateOf = (conclusion: string | null) =>
    readEvent("workflow_run", { repository, workflow_run: { ...run, conclusion } })?.news.state;
  expect(["success", "failure", "timed_out"].map(stateOf)).toEqual(["passed", "failed", "failed"]);
  expect([null, "cancelled"].map(stateOf)).toEqual(["running", "stopped"]);
});

test("a pull request goes from draft to merged, and keeps what a reviewer said", () => {
  const pull = {
    ...{ number: 3, title: "Pets", html_url: "https://github.com/pull/3", state: "open", user },
    ...{ draft: true, merged_at: null, updated_at: "2026-12-26T17:00:00Z" },
  };
  const read = (event: string, more: object) =>
    readEvent(event, { repository, action: "opened", pull_request: pull, ...more })?.news;
  const draft = { key: "3", title: "Pull request #3 Pets", state: "draft" };
  expect(read("pull_request", {})).toMatchObject(draft);
  const merged = { ...pull, draft: false, state: "closed", merged_at: "2026-12-26T18:00:00Z" };
  expect(read("pull_request", { action: "closed", pull_request: merged })?.state).toBe("merged");
  expect(read("pull_request", { action: "labeled" })).toBeUndefined();

  const review = (state: string) =>
    read("pull_request_review", { action: "submitted", review: { state, user } })?.review;
  expect(review("approved")).toBe("grace approved this");
  expect(review("commented")).toBeUndefined();
});

test("issues and releases are news, also from an account that is gone", () => {
  const issue = {
    ...{ number: 4, title: "Crash", html_url: "https://github.com/issues/4", state: "closed" },
    ...{ updated_at: "2026-12-26T17:00:00Z", user: null },
  };
  expect(readEvent("issues", { repository, action: "closed", issue })?.news).toMatchObject({
    ...{ kind: "issue", key: "4", title: "Issue #4 Crash", state: "closed", author: "someone" },
  });
  const release = {
    ...{ id: 9, tag_name: "2.0.0", html_url: "https://github.com/releases/9", author: user },
    published_at: "2026-12-26T17:00:00Z",
  };
  const read = (action: string) => readEvent("release", { repository, action, release })?.news;
  expect(read("published")).toMatchObject({ kind: "release", title: "Release 2.0.0" });
  expect(read("created")).toBeUndefined();
});
