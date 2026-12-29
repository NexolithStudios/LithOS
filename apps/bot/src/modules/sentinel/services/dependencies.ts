import type { Access } from "../../../platform/access/createAccess.ts";
import type { AuditLog } from "../../../platform/audit/createAuditLog.ts";
import type { DatabaseClient } from "../../../platform/database/createDatabase.ts";
import type { CaseBook } from "./createCaseBook.ts";
import type { Enforcer } from "./enforcer.ts";

/** What the services of Sentinel work with. */
export interface Dependencies {
  readonly client: DatabaseClient;
  readonly access: Access;
  readonly audit: AuditLog;
  readonly book: CaseBook;
  readonly enforcer: Enforcer;
}
