import { execFile } from "node:child_process";
import { openAsBlob } from "node:fs";
import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { AwsClient } from "aws4fetch";
import type { BackupConfig } from "../../config/loadConfig.ts";

const run = promisify(execFile);

export type Backups = ReturnType<typeof createBackups>;

/** Copies of the whole database in a private bucket, made with PostgreSQL's own tools. */
export function createBackups({ bucketUrl, keyId, key }: BackupConfig, databaseUrl: string) {
  // It doesn't have to try again by itself, because jobs already do that.
  const s3 = { service: "s3", region: "auto", retries: 0 };
  const bucket = new AwsClient({ accessKeyId: keyId, secretAccessKey: key, ...s3 });

  // The tools read these themselves. As arguments, they would end up in error messages.
  const address = new URL(databaseUrl);
  const database = decodeURIComponent(address.pathname.slice(1));
  const env = {
    PATH: process.env["PATH"],
    PGHOST: address.hostname,
    PGPORT: address.port,
    PGUSER: decodeURIComponent(address.username),
    PGPASSWORD: decodeURIComponent(address.password),
    PGDATABASE: database,
  };

  async function ask(name: string, request: RequestInit): Promise<Response> {
    const response = await bucket.fetch(`${bucketUrl}/${name}`, request);
    if (!response.ok) throw new Error(`The bucket answered ${response.status} for ${name}`);
    return response;
  }

  return {
    /** Replaces the copy of the same day last month, so there are never more than 31. */
    async save(signal: AbortSignal): Promise<{ name: string; bytes: number }> {
      const name = `day-${new Date().toISOString().slice(8, 10)}.dump`;
      await using folder = await mkdtempDisposable(join(tmpdir(), "backup-"));
      const file = join(folder.path, "backup.dump");
      await run("pg_dump", ["--format=custom", `--file=${file}`], { env, signal });
      const body = await openAsBlob(file);
      await ask(name, { method: "PUT", body, signal });
      return { name, bytes: body.size };
    },

    /** Only fills an empty database. Finding anything there undoes the whole thing. */
    async restore(name: string): Promise<void> {
      await using folder = await mkdtempDisposable(join(tmpdir(), "backup-"));
      const file = join(folder.path, "backup.dump");
      const response = await ask(name, {});
      await writeFile(file, await response.bytes());
      const options = ["--single-transaction", "--exit-on-error", "--no-owner", "--no-privileges"];
      await run("pg_restore", [...options, `--dbname=${database}`, file], { env });
    },
  };
}
