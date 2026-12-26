import { createHmac } from "node:crypto";
import { beforeEach, expect, test, vi } from "vitest";
import { createLogger } from "../../../platform/logging/createLogger.ts";
import { createGitHub } from "../github/createGitHub.ts";
import { createWebhookRoute } from "./createWebhookRoute.ts";

const webhookSecret = "a secret that only GitHub knows";
const github = createGitHub({ appId: "1", privateKey: "unused", webhookSecret });
const accept = vi.fn(() => Promise.resolve());
const catchUp = () => Promise.resolve();
const route = createWebhookRoute(github, { accept, catchUp }, createLogger("silent"));

const body = JSON.stringify({ zen: "Keep it simple." });
const sign = (text: string, secret = webhookSecret) =>
  `sha256=${createHmac("sha256", secret).update(text).digest("hex")}`;

async function send(signature: string | undefined, text = body) {
  const headers = {
    ...{ "x-github-delivery": "guid-1", "x-github-event": "push" },
    ...(signature === undefined ? {} : { "x-hub-signature-256": signature }),
  };
  return (await route.request("/github", { method: "POST", body: text, headers })).status;
}

beforeEach(() => {
  accept.mockClear();
});

test("takes in what GitHub signed", async () => {
  expect(await send(sign(body))).toBe(202);
  expect(accept).toHaveBeenCalledWith("guid-1", "push", { zen: "Keep it simple." });
});

test("refuses everything else", async () => {
  expect(await send(undefined)).toBe(401);
  expect(await send("sha256=0")).toBe(401);
  expect(await send(sign(body, "another secret"))).toBe(401);
  expect(await send(sign(body), `${body} `)).toBe(401);
  expect(await send(sign(body), "x".repeat(6 * 1024 * 1024))).toBe(413);
  expect(accept).not.toHaveBeenCalled();
});

test("asks GitHub to remember a delivery that couldn't be saved", async () => {
  accept.mockRejectedValueOnce(new Error("The database is away"));
  expect(await send(sign(body))).toBe(503);
});
