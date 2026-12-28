# Lithos

The Discord bot that runs Nexolith Studios. One application, four modules on a shared platform:

| Module   | Looks after                               | Status   |
| -------- | ----------------------------------------- | -------- |
| Core     | Projects, tasks, reports, releases        | In place |
| Pulse    | GitHub activity, builds, version tracking | In place |
| Nexus    | XP, achievements, quests                  | Planned  |
| Sentinel | Moderation, raid and spam protection      | Planned  |

The platform below them is in place too: configuration, logging, database, job queue, health checks,
permissions and an audit log.

## Getting started

You need a Discord application and a private test server.

1. In the [Developer Portal](https://discord.com/developers/applications), create an application.
   Under **Bot**, reset the token and copy it. No privileged intents are needed yet.
2. Under **Installation**, add the scopes `bot` and `applications.commands` to the server install,
   then open the install link and pick your test server.
3. Add two Codespaces secrets for this repository: `DISCORD_TOKEN`, and `DISCORD_DEV_SERVER_ID` with
   the ID of your test server. Outside Codespaces, copy `apps/bot/.env.example` to `apps/bot/.env`.
4. Open the repository in a Codespace. It installs everything, starts PostgreSQL and creates the
   tables.
5. Run `pnpm dev`, then use `/about` in your test server.

Use a separate Discord application for the live bot, so testing never touches it. Without
`DISCORD_DEV_SERVER_ID`, commands are registered in every server the bot is in.

## Commands in Discord

| Command                                | What it does                                          |
| -------------------------------------- | ----------------------------------------------------- |
| `/projects`                            | Shows the studio and its projects                     |
| `/report`, `/suggest`                  | Send a bug or an idea                                 |
| `/github activity`                     | Repositories, their builds and the latest changes     |
| `/about`                               | Version, uptime and health of the bot                 |
| `/studio`                              | Open work, waiting reports and drafts of all projects |
| `/task`                                | Create, list, view, assign and close tasks            |
| `/devlog`, `/announcement`, `/release` | Draft, preview, publish and edit updates              |
| `/testing`                             | Ask testers to try a version, and read what they say  |
| `/docs`                                | Internal documents with their earlier versions        |
| `/project`                             | Set up a project                                      |
| `/repo`                                | Connect a GitHub repository to a project              |
| `/settings`, `/permissions`            | Choose who is staff, and make exceptions              |
| Menu of a message: Report as bug       | Turns the message into a bug report                   |
| Menu of a message: Create task         | Turns the message into a task                         |

Discord shows the first four and Report as bug to everyone, `/project`, `/repo`, `/settings` and
`/permissions` to people with its Manage Server permission, and the rest to people with Manage
Messages. To show the team commands to your developers, open Server Settings, then Integrations, and
allow their role. That only decides who sees a command. The bot checks who may use it.

## Setting up a project

1. `/project create` asks for its name, a short code such as `FC`, a description and links. The code
   goes in front of the numbers of tasks and reports, as in `FC-12`. Only the team sees a new project
   until you choose "Everyone can see it".
2. **Channels** decides where its messages go. Anything without a channel still works, but isn't
   posted. Cards appear from the moment you choose a channel, and stay up to date where they are.
3. **Team** adds people. Leads manage the project, developers handle tasks, reports and updates, and
   testers give feedback. People on the team open the project through `/projects`.

Reports and tasks move together: finishing the task of a report finishes the report, and the other way
round. `/release draft` collects what was finished since the last release. Nothing is published before
someone presses Publish. Every Monday at 14:00 UTC, the tasks channel gets a summary of the last week.

A project belongs to the Discord server it was made in. Other servers never see it.

## Connecting GitHub

Pulse signs in as a GitHub App that belongs to the organization. Without these settings it stays off,
and everything else works as usual:

| Setting             | Where it comes from                                                              |
| ------------------- | -------------------------------------------------------------------------------- |
| `GH_APP_ID`         | The page of the app, at the top                                                  |
| `GH_PRIVATE_KEY`    | The whole `.pem` file that **Credentials**, **Key pairs**, **New key** downloads |
| `GH_WEBHOOK_SECRET` | You make it up. It has to be the same on the page of the app                     |

The app needs read access to contents, issues, pull requests and actions, and these events: push,
workflow run, pull request, pull request review, issues and release. Its webhook URL is the address
of the bot with `/github` at the end.

`/repo` connects a public repository to a project and chooses where its news goes. One push makes one
message, which also shows how its builds are doing. When `mod_version` in `gradle.properties` changes
on the main branch, the bot asks in the tasks channel whether it is time for a release.

GitHub sends everything only once. At the start and every minute, the bot fetches what it missed.
GitHub keeps that for three days. So in a Codespace, news arrives within a minute. To get it at once,
make port 3000 public in the Ports tab.

## Who may do what

`/settings` chooses which Discord roles count as Owner, Administrator, Developer, Moderator or Tester.
`/permissions` makes exceptions, for the whole server or for one project. The first of these rules
that gives an answer wins:

1. Owners can do everything. The person who owns the Discord server is always one.
2. An exception for the member. One for the project comes before one for the server.
3. An exception for one of the member's roles, in the same order. When roles disagree, the one that
   denies wins.
4. What the member's studio role can do, or their role on the team of the project. The list is in
   `src/platform/access/permissions.ts`.
5. Otherwise, the answer is no, except for reports and suggestions. Everyone may send those.

Nobody can hand out more than they have themselves. The bot checks these rules on every action. Every
change is saved in an audit log that the database refuses to change. Changes that matter to staff are
also posted in the staff log channel, if you choose one.

## Scripts

| Script            | What it does                                                 |
| ----------------- | ------------------------------------------------------------ |
| `pnpm dev`        | Runs the bot, restarts it on changes, prints readable logs   |
| `pnpm start`      | Runs the bot as in production, with one JSON object per line |
| `pnpm check`      | Types, lint, formatting and module boundaries                |
| `pnpm test`       | All tests. Needs PostgreSQL, and empties `lithos_test`       |
| `pnpm test:unit`  | Only the tests that need no database                         |
| `pnpm format`     | Formats every file                                           |
| `pnpm db:plan`    | Writes a migration for your change to the database contract  |
| `pnpm db:migrate` | Applies migrations that haven't run yet                      |

## Changing the database

1. Edit the files in `apps/bot/prisma/contract`.
2. Run `pnpm db:plan --name what-changed` and read the SQL it prints.
3. Run `pnpm db:migrate`.
4. Commit the contract, the migration and the generated files together. CI fails if one is missing.

## How it is organized

```text
apps/bot/
  prisma/contract/     what the database looks like
  prisma/migrations/   how it got there
  src/main.ts          start-up and shutdown
  src/restore.ts       fills an empty database with a backup
  src/config/          environment variables
  src/platform/        shared by every module
  src/modules/core/    one folder per module, each with the same parts:
    domain/            rules without a database or Discord
    services/          what the module can do, and who may do it
    discord/           commands, panels, forms and jobs that post messages
  test/                tests that need PostgreSQL
```

`pnpm boundaries` keeps the modules apart: a module can only be used through its `index.ts`, the
platform can't depend on any of them, and services know nothing about Discord. A dashboard can later
call the same services.

Node runs the TypeScript files directly, so there is no build step. That rules out enums and
parameter properties, and the compiler reports them.

## Running it all the time

The `Dockerfile` holds everything the bot needs, so it runs on any host that takes one. The host sets
the variables from `apps/bot/.env.example`, and has a PostgreSQL 18 database next to it. Every start
brings the database up to date first.

Only one copy may run with the same Discord token. Otherwise both answer the same command. Use a
second Discord application for development.

## Backups

With a private bucket, the bot saves a copy of the whole database every night at 08:00 UTC. The files
are called `day-01.dump` to `day-31.dump`, so each one is replaced after a month. `/about` shows when
the last one was saved. Any storage that works like Amazon S3 will do:

| Setting         | What it is                                                            |
| --------------- | --------------------------------------------------------------------- |
| `BACKUP_URL`    | Address of the bucket itself, such as `https://my-bucket.example.com` |
| `BACKUP_KEY_ID` | ID of a key that may read and write there                             |
| `BACKUP_KEY`    | The key itself                                                        |

To bring a copy back:

1. Set `RESTORE_BACKUP` to the name of the file, such as `day-28.dump`.
2. Give the bot an empty database and start it. It fills the database before it does anything else.
3. Remove `RESTORE_BACKUP`. Nothing happens if you forget, because only an empty database is filled.

## Health checks

- `GET /live` answers 200 while the process runs. Point your host's restart check here.
- `GET /health` also checks Discord and the database, and answers 503 when one of them is down.
