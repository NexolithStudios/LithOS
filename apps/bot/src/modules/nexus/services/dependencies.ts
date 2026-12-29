import type { Access } from "../../../platform/access/createAccess.ts";
import type { AuditLog } from "../../../platform/audit/createAuditLog.ts";
import type { DatabaseClient } from "../../../platform/database/createDatabase.ts";
import type { JobQueue } from "../../../platform/jobs/createJobQueue.ts";
import type { Core } from "../../core/index.ts";

/** What the services of Nexus work with. */
export interface Dependencies {
  readonly client: DatabaseClient;
  readonly queue: JobQueue;
  readonly access: Access;
  readonly audit: AuditLog;
  readonly core: Pick<Core, "credits" | "projects" | "teamsOf">;
}
