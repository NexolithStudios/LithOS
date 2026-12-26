import type { Actor } from "../../../platform/access/actor.ts";
import { Refusal } from "../../../platform/access/refusal.ts";
import type { Core, CoreOptions } from "../../core/index.ts";
import { newsKinds, type NewsKind, type RepositoryName } from "../domain/news.ts";
import type { GitHub } from "../github/createGitHub.ts";

export type Repositories = ReturnType<typeof createRepositories>;
export type Repository = Awaited<ReturnType<Repositories["find"]>>;

/** Which repositories belong to which project, and where their news goes. */
export function createRepositories(
  { client, access, audit }: Pick<CoreOptions, "client" | "access" | "audit">,
  { projects, offerRelease }: Pick<Core, "projects" | "offerRelease">,
  github: GitHub,
) {
  /** Finds a connected repository, for people who manage its project. */
  async function find(actor: Actor, id: string) {
    const found = await client.orm.pulse.Repository.where({ id }).include("feeds").first();
    if (!found) throw new Refusal("That repository isn't connected anymore.");
    const project = await projects.find(actor, found.projectId);
    await access.demand(actor, "projects.manage", project.id);
    return { ...found, project };
  }

  /** Looks up the version on the main branch. The mods of the studio keep it in this file. */
  async function checkVersion({ githubId, fullName }: RepositoryName): Promise<void> {
    const linked = await client.orm.pulse.Repository.where({ githubId }).all();
    if (linked.length === 0) return;
    const file = await github.readFile(fullName, "gradle.properties");
    const version = /^\s*mod_version\s*=\s*([\w.+-]{1,30})\s*$/m.exec(file ?? "")?.[1];
    if (!version) return;
    for (const { id, projectId, version: before } of linked) {
      if (before === version) continue;
      await client.transaction(async (tx) => {
        await tx.orm.pulse.Repository.where({ id }).updateFirst({ version });
        if (before) await offerRelease(tx, projectId, version);
      });
    }
  }

  return {
    find,
    checkVersion,

    /** Connects a repository to a project, unless it already is. Returns its ID. */
    async connect(actor: Actor, projectReference: string, name: string): Promise<string> {
      const project = await projects.find(actor, projectReference);
      await access.demand(actor, "projects.manage", project.id);
      const wanted = name.trim().toLowerCase();
      const visible = await github.repositories();
      const found = visible.find(({ fullName }) => fullName.toLowerCase() === wanted);
      if (!found) {
        throw new Refusal(
          "I can't see that repository. It has to be public, with my app installed.",
        );
      }
      const { githubId, fullName } = found;
      const id = await audit.change(actor, async (tx, record) => {
        const table = tx.orm.pulse.Repository;
        const known = await table.first({ projectId: project.id, githubId });
        if (known) return known.id;
        const added = await table.create({ projectId: project.id, githubId, fullName });
        record({
          action: "repository.connect",
          summary: `connected ${fullName} to ${project.name}`,
          before: null,
          after: { fullName },
        });
        return added.id;
      });
      await checkVersion(found);
      return id;
    },

    async disconnect(actor: Actor, id: string): Promise<void> {
      const { fullName, project } = await find(actor, id);
      await audit.change(actor, async (tx, record) => {
        await tx.orm.pulse.Repository.where({ id }).deleteAll();
        record({
          action: "repository.disconnect",
          summary: `disconnected ${fullName} from ${project.name}`,
          before: { fullName },
          after: null,
        });
      });
    },

    /** Chooses where some kinds of news go. `null` switches them off. */
    async setFeeds(actor: Actor, id: string, kinds: NewsKind[], channelId: string | null) {
      const { fullName, feeds } = await find(actor, id);
      await audit.change(actor, async (tx, record) => {
        const { Feed } = tx.orm.pulse;
        await Feed.where({ repositoryId: id })
          .where((feed) => feed.kind.in(kinds))
          .deleteAll();
        if (channelId) {
          await Feed.createAll(kinds.map((kind) => ({ repositoryId: id, kind, channelId })));
        }
        const what = `${kinds.map((kind) => newsKinds[kind].toLowerCase()).join(", ")} of ${fullName}`;
        record({
          action: "repository.feeds",
          summary: channelId ? `sends ${what} to <#${channelId}>` : `switched off ${what}`,
          before: Object.fromEntries(feeds.map((feed) => [feed.kind, feed.channelId])),
          after: Object.fromEntries(kinds.map((kind) => [kind, channelId])),
        });
      });
    },
  };
}
