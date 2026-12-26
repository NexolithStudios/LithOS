import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Logger } from "../../../platform/logging/createLogger.ts";
import type { GitHub } from "../github/createGitHub.ts";
import type { Deliveries } from "../services/createDeliveries.ts";

const limit = bodyLimit({
  maxSize: 5 * 1024 * 1024,
  onError: ({ text }) => text("That's too much.", 413),
});

/** Where GitHub sends its news. It saves them and answers at once, because GitHub doesn't wait. */
export function createWebhookRoute(github: GitHub, deliveries: Deliveries, logger: Logger) {
  return new Hono()
    .post("/github", limit, async ({ req, text }) => {
      const body = await req.text();
      const signature = req.header("x-hub-signature-256");
      if (!signature || !(await github.isGenuine(body, signature))) {
        return text("This isn't signed by GitHub.", 401);
      }
      const guid = req.header("x-github-delivery") ?? "";
      await deliveries.accept(guid, req.header("x-github-event") ?? "", JSON.parse(body));
      return text("Thanks!", 202);
    })
    .onError((error, { text }) => {
      // GitHub writes this down as a failure, so the bot fetches the delivery later.
      logger.error({ err: error }, "could not take in a delivery from GitHub");
      return text("Try again later.", 503);
    });
}
