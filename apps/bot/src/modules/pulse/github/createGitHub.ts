import { App, Octokit, RequestError } from "octokit";
import type { GithubConfig } from "../../../config/loadConfig.ts";
import type { RepositoryName } from "../domain/news.ts";

export type GitHub = ReturnType<typeof createGitHub>;

/** Fails right away. Jobs are tried again anyway, and people shouldn't have to wait. */
const Impatient = Octokit.defaults({ retry: { enabled: false } });

/** Long enough to type a name, short enough to notice a new repository. */
const FRESH_MS = 60_000;

const splitName = (fullName: string) => {
  const [owner = "", repo = ""] = fullName.split("/");
  return { owner, repo };
};

/** Everything the bot asks GitHub, signed in as the studio's own GitHub App. */
export function createGitHub({ appId, privateKey, webhookSecret }: GithubConfig) {
  const webhooks = { secret: webhookSecret };
  const app = new App({ appId, privateKey, webhooks, Octokit: Impatient });
  const { rest, paginate } = app.octokit;

  let known: RepositoryName[] = [];
  let askedAt = 0;

  async function repositories(): Promise<RepositoryName[]> {
    askedAt = Date.now();
    const found: RepositoryName[] = [];
    for await (const { repository } of app.eachRepository.iterator()) {
      const { id, full_name: fullName } = repository;
      if (!repository.private) found.push({ githubId: String(id), fullName });
    }
    known = found;
    return found;
  }

  return {
    /** The name of the app. Fails when the key or the number is wrong. */
    async appName(): Promise<string> {
      const { data } = await rest.apps.getAuthenticated();
      return data?.name ?? "GitHub App";
    },

    /** Whether a request really came from GitHub. Nothing in it counts before this says so. */
    isGenuine: (body: string, signature: string) => app.webhooks.verify(body, signature),

    /** The public repositories that the app is installed on. */
    repositories,

    /**
     * The same list from memory. Discord waits three seconds for suggestions, and GitHub can take
     * two of them.
     */
    knownRepositories(): RepositoryName[] {
      if (Date.now() - askedAt > FRESH_MS) repositories().catch(() => undefined);
      return known;
    },

    /** A file on the main branch, or nothing when there is no such file. */
    async readFile(fullName: string, path: string): Promise<string | undefined> {
      const name = splitName(fullName);
      const installation = await rest.apps.getRepoInstallation(name);
      const octokit = await app.getInstallationOctokit(installation.data.id);
      try {
        const format = { mediaType: { format: "raw" } };
        const { data } = await octokit.rest.repos.getContent({ ...name, path, ...format });
        return typeof data === "string" ? data : undefined;
      } catch (error) {
        if (error instanceof RequestError && error.status === 404) return undefined;
        throw error;
      }
    },

    /** What GitHub sent in the last three days, newest first, a hundred at a time. */
    async *sent() {
      const pages = paginate.iterator(rest.apps.listWebhookDeliveries, { per_page: 100 });
      for await (const { data } of pages) yield data;
    },

    async payloadOf(deliveryId: number | bigint): Promise<unknown> {
      // Very long numbers work here too. Only the types of the library don't say so.
      const { data } = await rest.apps.getWebhookDelivery({ delivery_id: deliveryId as number });
      return data.request.payload;
    },
  };
}
