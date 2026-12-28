import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { buffer } from "node:stream/consumers";
import { Client } from "pg";
import { afterAll, expect, test } from "vitest";
import { createBackups } from "../src/platform/backup/createBackups.ts";
import { openCore } from "./support/openCore.ts";
import { openDatabase } from "./support/openDatabase.ts";
import { testDatabaseUrl } from "./support/testDatabaseUrl.ts";

/** Stands in for the bucket. */
const files = new Map<string | undefined, Buffer>();
let status = 200;
const server = createServer((request, response) => {
  void buffer(request).then((body) => {
    if (request.method === "PUT") files.set(request.url, body);
    response.statusCode = request.headers.authorization?.includes("Credential=id/") ? status : 401;
    response.end(files.get(request.url));
  });
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const { port } = server.address() as AddressInfo;
const bucket = { bucketUrl: `http://127.0.0.1:${port}/backups`, keyId: "id", key: "hunter2" };

const core = await openCore("backups");
const { signal } = new AbortController();
afterAll(async () => {
  server.close();
  await core.close();
});

test("a backup fills an empty database, and leaves any other alone", async () => {
  const { id } = await core.addProject("BACK");
  const { name, bytes } = await createBackups(bucket, testDatabaseUrl().href).save(signal);
  expect(name).toMatch(/^day-\d\d\.dump$/);
  expect(files.get(`/backups/${name}`)).toHaveLength(bytes);

  const url = testDatabaseUrl();
  const admin = new Client({ connectionString: url.href });
  await admin.connect();
  await admin.query("drop database if exists lithos_restored_test with (force)");
  await admin.query("create database lithos_restored_test");
  await admin.end();
  url.pathname = "/lithos_restored_test";

  const empty = createBackups(bucket, url.href);
  await empty.restore(name);
  await expect(empty.restore(name)).rejects.toThrow("already exists");
  const restored = openDatabase(url.href);
  expect(await restored.client.orm.core.Project.first({ id })).toMatchObject({ code: "BACK" });
  await restored.close();
});

test("a problem is reported without the key or the password", async () => {
  status = 403;
  const backups = createBackups(bucket, testDatabaseUrl().href);
  await expect(backups.save(signal)).rejects.toThrow("The bucket answered 403 for day-");

  const wrong = createBackups(bucket, "postgres://lithos:hunter2@127.0.0.1:1/lithos");
  await expect(wrong.save(signal)).rejects.toThrow("Connection refused");
  await expect(wrong.save(signal)).rejects.not.toThrow("hunter2");
});
