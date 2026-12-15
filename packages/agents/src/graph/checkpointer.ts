import { MemorySaver } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import pg from "pg";

const SCHEMA = "langgraph";
let memory: MemorySaver | undefined;
let postgres: PostgresSaver | undefined;

/** Module singleton. `setup()` is not called here; run `scripts/langgraph-setup.ts` or migration 0017. */
export function checkpointSaver(): MemorySaver | PostgresSaver {
  const url = process.env.LANGGRAPH_DATABASE_URL?.trim();
  if (!url) {
    memory ??= new MemorySaver();
    return memory;
  }
  if (!postgres) {
    const pool = new pg.Pool({ connectionString: url, max: 4, idleTimeoutMillis: 10_000 });
    postgres = new PostgresSaver(pool, undefined, { schema: SCHEMA });
  }
  return postgres;
}

export async function setupLangGraphSchema(connectionString: string): Promise<void> {
  const pool = new pg.Pool({ connectionString, max: 1 });
  try {
    const saver = new PostgresSaver(pool, undefined, { schema: SCHEMA });
    await saver.setup();
    await pool.query("revoke all on schema langgraph from public, anon, authenticated");
    await pool.query("revoke all on all tables in schema langgraph from public, anon, authenticated");
    for (const table of ["checkpoint_migrations", "checkpoints", "checkpoint_blobs", "checkpoint_writes"]) {
      await pool.query(`alter table langgraph.${table} enable row level security`);
      await pool.query(`alter table langgraph.${table} force row level security`);
    }
  } finally {
    await pool.end();
  }
}

export async function pruneCheckpoints(inactiveDays: number): Promise<{ deletedThreads: number } | { skipped: true }> {
  const url = process.env.LANGGRAPH_DATABASE_URL?.trim();
  if (!url) return { skipped: true };
  const days = Number.isInteger(inactiveDays) && inactiveDays > 0 ? inactiveDays : 30;
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    const stale = await pool.query<{ thread_id: string }>(
      `select distinct c.thread_id
       from langgraph.checkpoints c
       left join public.chat_threads t
         on t.id::text = split_part(c.thread_id, ':', 2)
        and t.tenant_id::text = split_part(c.thread_id, ':', 1)
       where t.id is null
          or t.updated_at < now() - make_interval(days => $1)`,
      [days],
    );
    const ids = stale.rows.map((row) => row.thread_id);
    if (ids.length === 0) return { deletedThreads: 0 };
    await pool.query("delete from langgraph.checkpoint_writes where thread_id = any($1::text[])", [ids]);
    await pool.query("delete from langgraph.checkpoint_blobs where thread_id = any($1::text[])", [ids]);
    await pool.query("delete from langgraph.checkpoints where thread_id = any($1::text[])", [ids]);
    return { deletedThreads: ids.length };
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (code === "42P01" || code === "3F000") return { skipped: true };
    throw error;
  } finally {
    await pool.end();
  }
}
