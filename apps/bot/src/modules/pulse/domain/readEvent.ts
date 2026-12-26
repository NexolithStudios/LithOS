import { z } from "zod";
import type { BuildState, News } from "./news.ts";

const SHOWN_COMMITS = 10;

const text = z.string();
const time = z.coerce.date();
/** Empty when the account doesn't exist anymore. */
const person = z
  .object({ login: text })
  .nullish()
  .transform((found) => found?.login ?? "someone");

const push = z
  .object({
    ref: text,
    after: text,
    compare: text,
    pusher: z.object({ name: text }),
    head_commit: z.object({ timestamp: time }).nullable(),
    commits: z.array(z.object({ id: text, message: text, url: text })),
  })
  .transform(({ ref, after, compare, pusher, head_commit, commits }): News | undefined => {
    const branch = /^refs\/heads\/(.+)$/.exec(ref)?.[1];
    // Tags, and branches that were only created or deleted, bring no commits.
    if (!branch || !head_commit || commits.length === 0) return undefined;
    return {
      kind: "push",
      key: `${branch}:${after}`,
      title: commits.length === 1 ? "1 commit" : `${commits.length} commits`,
      url: compare,
      author: pusher.name,
      happenedAt: head_commit.timestamp,
      branch,
      commit: after,
      commits: commits
        .slice(-SHOWN_COMMITS)
        .map(({ id, message, url }) => ({ id, url, title: message.split("\n")[0] ?? "" })),
    };
  });

/** How GitHub says that a build didn't fail. */
const CONCLUSIONS: Readonly<Record<string, BuildState>> = {
  success: "passed",
  neutral: "passed",
  cancelled: "stopped",
  skipped: "stopped",
  stale: "stopped",
  action_required: "stopped",
};

const build = z
  .object({
    workflow_run: z.object({
      id: z.number(),
      name: text.nullish(),
      run_number: z.number(),
      html_url: text,
      head_branch: text.nullable(),
      head_sha: text,
      conclusion: text.nullable(),
      updated_at: time,
      actor: person,
    }),
  })
  .transform(({ workflow_run: run }): News => ({
    kind: "build",
    key: String(run.id),
    title: `${run.name ?? "Build"} #${run.run_number}`,
    url: run.html_url,
    author: run.actor,
    happenedAt: run.updated_at,
    state: run.conclusion === null ? "running" : (CONCLUSIONS[run.conclusion] ?? "failed"),
    branch: run.head_branch,
    commit: run.head_sha,
  }));

/** What a pull request and an issue have in common. */
const item = z.object({
  number: z.number(),
  title: text,
  html_url: text,
  state: z.enum(["open", "closed"]),
  draft: z.boolean().nullish(),
  merged_at: text.nullish(),
  updated_at: time,
  user: person,
});

function describe(kind: "pull" | "issue", found: z.infer<typeof item>): News {
  const { number, title, state } = found;
  return {
    kind,
    key: String(number),
    title: `${kind === "pull" ? "Pull request" : "Issue"} #${number} ${title}`,
    url: found.html_url,
    author: found.user,
    happenedAt: found.updated_at,
    state: found.merged_at ? "merged" : state === "open" && found.draft ? "draft" : state,
  };
}

/** The other actions, such as a new label, are not worth a message. */
const CHANGES = /^(opened|edited|closed|reopened|ready_for_review|converted_to_draft)$/;

const pull = z
  .object({ action: text, pull_request: item })
  .transform(({ action, pull_request }) =>
    CHANGES.test(action) ? describe("pull", pull_request) : undefined,
  );

const issue = z
  .object({ action: text, issue: item })
  .transform(({ action, issue: found }) =>
    CHANGES.test(action) ? describe("issue", found) : undefined,
  );

const review = z
  .object({ action: text, review: z.object({ state: text, user: person }), pull_request: item })
  .transform(({ action, review: { state, user }, pull_request }) => {
    if (action !== "submitted" || state === "commented") return undefined;
    const words = state === "approved" ? "approved this" : "asked for changes";
    return { ...describe("pull", pull_request), review: `${user} ${words}` };
  });

const release = z
  .object({
    action: text,
    release: z.object({
      id: z.number(),
      tag_name: text,
      html_url: text,
      published_at: time,
      author: person,
    }),
  })
  .transform(({ action, release: found }): News | undefined => {
    if (action !== "published") return undefined;
    return {
      kind: "release",
      key: String(found.id),
      title: `Release ${found.tag_name}`,
      url: found.html_url,
      author: found.author,
      happenedAt: found.published_at,
      state: "published",
    };
  });

/** Turns each event that can bring news into news. */
const readers = new Map<string, z.ZodType<News | undefined>>([
  ["push", push],
  ["workflow_run", build],
  ["pull_request", pull],
  ["pull_request_review", review],
  ["issues", issue],
  ["release", release],
]);

const source = z.object({
  repository: z.object({
    id: z.number(),
    full_name: text,
    private: z.boolean(),
    default_branch: text,
  }),
});

export const bringsNews = (event: string) => readers.has(event);

/** Puts an event in our own words. Nothing comes back when it isn't news, or has to stay private. */
export function readEvent(event: string, payload: unknown) {
  const news = readers.get(event)?.parse(payload);
  if (!news) return undefined;
  const { repository } = source.parse(payload);
  if (repository.private) return undefined;
  return {
    news,
    repository: { githubId: String(repository.id), fullName: repository.full_name },
    onMain: news.kind === "push" && news.branch === repository.default_branch,
  };
}
