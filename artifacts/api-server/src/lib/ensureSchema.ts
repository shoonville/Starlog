import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";

/**
 * Columns added after launch, created here if the database doesn't have them yet.
 *
 * Every Drizzle query on a table names all of its columns, so one missing column breaks
 * everything that touches the table (the demo, loading a sky). `db push` on Pull and the
 * schema copy on Republish normally add them, but if either is skipped the app would
 * stop working; this makes sure it doesn't. Only ever add nullable columns or columns
 * with a default here: each statement must be safe to run on every start.
 */
const ADDED_COLUMNS = [
  sql`alter table tasks add column if not exists repeat_day integer`,
  sql`alter table tasks add column if not exists due_time varchar(5)`,
];

export async function ensureSchema() {
  for (const statement of ADDED_COLUMNS) {
    try {
      await db.execute(statement);
    } catch (err) {
      logger.error({ err }, "Couldn't add a missing database column");
    }
  }
}
