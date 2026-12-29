# Lithos

The Discord bot that runs Nexolith Studios. One application, four modules on a shared platform:

| Module   | Looks after                               | Status   |
| -------- | ----------------------------------------- | -------- |
| Core     | Projects, tasks, reports, releases        | In place |
| Pulse    | GitHub activity, builds, version tracking | In place |
| Nexus    | XP, achievements, quests                  | Planned  |
| Sentinel | Moderation, raid and spam protection      | In place |

The platform below them is in place too: configuration, logging, database, job queue, health checks,
permissions and an audit log.

## Getting started

You need a Discord application and a private test server.

1. In the [Developer Portal](https://discord.com/developers/applications), create an application.
   Under **Bot**, reset the token and copy it. On the same page, switch on **Server Members Intent**
   and **Message Content Intent**. The bot also runs without them, but then it can't look for spam,
   links, young accounts and raids.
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
| `/appeal`                              | Ask for another look at a warning or a ban            |
| `/about`                               | Version, uptime and health of the bot                 |
| `/studio`                              | Open work, waiting reports and drafts of all projects |
| `/task`                                | Create, list, view, assign and close tasks            |
| `/devlog`, `/announcement`, `/release` | Draft, preview, publish and edit updates              |
| `/testing`                             | Ask testers to try a version, and read what they say  |
| `/docs`                                | Internal documents with their earlier versions        |
| `/moderation`                          | Warn, time out, kick, ban, and look at cases          |
| `/project`                             | Set up a project                                      |
| `/repo`                                | Connect a GitHub repository to a project              |
| `/settings`, `/permissions`            | Choose who is staff, and make exceptions              |
| Menu of a message: Report as bug       | Turns the message into a bug report                   |
| Menu of a message: Create task         | Turns the message into a task                         |
| Menu of a message: Warn member         | Warns its author, and keeps the message as evidence   |
| Menu of a member: View history         | Every case about them                                 |

Discord shows the first five and Report as bug to everyone, `/project`, `/repo`, `/settings` and
`/permissions` to people with its Manage Server permission, `/moderation`, Warn member and View
history to people with Timeout Members, and the rest to people with Manage Messages. To show the team
commands to your developers, open Server Settings, then Integrations, and allow their role. That only
decides who sees a command. The bot checks who may use it.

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

## Moderation

1. Open Server Settings, Roles, and give the bot's role these permissions: Timeout Members, Kick
   Members, Ban Members, Manage Messages, Read Message History and View Audit Log. Move the role above
   those of the people it should be able to act on.
2. Open `/settings`, then **Moderation**. It says which permissions are still missing. Choose a channel
   that only staff can see. Cases and appeals are posted there, with buttons to change them.
3. If points should lead to more by themselves, add steps, such as a timeout of a day for 3 points in
   30 days.

Whatever is done to a member becomes a case with a number, a reason and a history. That includes bans,
kicks and timeouts that staff make by hand in Discord, even while the bot is off. A case can be taken
back, but it is never deleted. Nobody can act on someone whose highest role isn't below their own.

The member gets a direct message with the reason and an Appeal button. For a ban it goes out first,
because Discord doesn't deliver messages from a bot that shares no server with someone. Whoever doesn't
accept direct messages can still use `/appeal` while they are in the server.

What a member wrote is only saved when it becomes a case, because someone warns them from the menu of
that message or because a rule finds it. It is deleted 90 days after the case was closed.

## Protection

`/settings`, **Protection** has rules that act by themselves:

| Rule           | Looks for                                                                 |
| -------------- | ------------------------------------------------------------------------- |
| Spam           | Too many messages at once, or copies of one message, also across channels |
| Links          | Blocked sites, invites to other servers, sites that imitate a known one   |
| Young accounts | Accounts that are only a few days old when they join                      |
| Raids          | Many people joining within a short time                                   |
| Blocked words  | Your own list                                                             |
| Insults        | Discord's lists of slurs, sexual words and swear words                    |
| Mass mentions  | Messages that ping a lot of people                                        |
| Suspected spam | Whatever Discord takes for spam                                           |

1. The bot's role also needs Manage Roles and Manage Server. In the Developer Portal, under **Bot**,
   Server Members Intent and Message Content Intent have to be on. Restart the bot after that.
2. Make a role that can't write in any channel, and choose it as the holding role. Young accounts and
   people who join during a raid wait with it.
3. Open a rule and choose **Only watch**. It writes down what it would have done, in the channel for
   cases. Once it finds the right things, choose **Enforce**.

When an enforced rule finds something, that becomes a case like any other, with points that count
towards the steps. The rules leave administrators, developers and moderators alone. To make exceptions,
use `/permissions` with "skip the automatic rules", or choose channels without rules.

The bot compares links with your lists and with the names of well-known sites. It never opens them.

About a raid there is one message, which stays up to date. Its buttons pause and open the invites, let
everyone in after a false alarm, or kick everyone who joined.

The last four rules are carried out by Discord's AutoMod, which stops a message before anyone sees it.
Change them here and not in Discord, because the bot puts them back once an hour. AutoMod rules that
you made yourself stay as they are.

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
