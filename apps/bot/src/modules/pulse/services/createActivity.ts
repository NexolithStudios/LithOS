import type { Actor } from "../../../platform/access/actor.ts";
import type { ProjectDirectory } from "../../../platform/access/projectDirectory.ts";
import type { DatabaseClient } from "../../../platform/database/createDatabase.ts";

const SHOWN_NEWS = 10;

export type Activity = ReturnType<typeof createActivity>;
export type ActivityView = Awaited<ReturnType<Activity["view"]>>;

/** What happened lately, for everyone who may see the project. */
export function createActivity(client: DatabaseClient, projects: ProjectDirectory) {
  const news = () => client.orm.pulse.News.orderBy((found) => found.happenedAt.desc());

  async function repositoriesOf(projectIds: string[]) {
    const repositories = await client.orm.pulse.Repository.where((repository) =>
      repository.projectId.in(projectIds),
    )
      .orderBy((repository) => repository.fullName.asc())
      .all();
    return Promise.all(
      repositories.map(async (repository) => {
        const build = await news().where({ repositoryId: repository.id, kind: "build" }).first();
        return { ...repository, build };
      }),
    );
  }

  return {
    /** The repositories of one project, or of all that the actor may see. */
    async view(actor: Actor, reference: string | null) {
      const chosen = reference
        ? [await projects.find(actor, reference)]
        : await projects.search(actor, "");
      const repositories = await repositoriesOf(chosen.map(({ id }) => id));
      const ids = repositories.map(({ id }) => id);
      // The builds are left out here, because each repository already shows its latest one.
      const latest = await news()
        .where((found) => found.repositoryId.in(ids))
        .where((found) => found.kind.neq("build"))
        .limit(SHOWN_NEWS)
        .include("repository")
        .all();
      return { repositories, latest };
    },

    /** How the latest build of a project went, for `/studio`. */
    async latestBuild(projectId: string) {
      const builds = (await repositoriesOf([projectId])).flatMap(({ build }) => build ?? []);
      return builds.sort((a, b) => b.happenedAt.getTime() - a.happenedAt.getTime())[0]?.state;
    },
  };
}
