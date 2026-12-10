import { readFileSync } from "node:fs";
import pg from "pg";
import { config } from "./config.js";

let pool: pg.Pool | null = null;
function db() {
  if (!config.databaseUrl) throw new Error("DATABASE_URL is not set.");
  return (pool ??= new pg.Pool({ connectionString: config.databaseUrl, max: 3 }));
}

export async function migrate(): Promise<void> {
  await db().query(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
}

export type UserRow = {
  address: `0x${string}`;
  enabled: boolean;
  safety_threshold: string; // NUMERIC comes back as a string from pg
  simulate_freeze: boolean;
};

/** Users the agent may act for. Paused users are excluded, so they also drop out of the CDP Policy. */
export async function listActiveUsers(): Promise<UserRow[]> {
  const { rows } = await db().query<UserRow>(
    "SELECT address, enabled, safety_threshold, simulate_freeze FROM users WHERE enabled ORDER BY created_at",
  );
  return rows;
}

export async function isKilled(): Promise<boolean> {
  const { rows } = await db().query("SELECT value FROM control WHERE key = 'kill_switch'");
  return rows[0]?.value?.killed === true;
}

export async function heartbeat(info: Record<string, unknown>): Promise<void> {
  await db().query(
    `INSERT INTO control (key, value, updated_at) VALUES ('worker_heartbeat', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify({ ...info, at: new Date().toISOString() })],
  );
}

export async function recordCheck(address: string, healthFactor: number, status: string): Promise<void> {
  // Health factor is effectively infinite with no debt; store NULL rather than a 1e59 float.
  const hf = Number.isFinite(healthFactor) && healthFactor < 1e6 ? healthFactor : null;
  await db().query(
    "UPDATE users SET last_health_factor = $2, last_checked_at = now(), last_status = $3 WHERE address = $1",
    [address, hf, status],
  );
}

export async function logEvent(address: string | null, type: string, payload: Record<string, unknown> = {}): Promise<void> {
  console.log(JSON.stringify({ at: new Date().toISOString(), address, type, ...payload }));
  await db().query("INSERT INTO events (address, type, payload) VALUES ($1, $2, $3)", [
    address,
    type,
    JSON.stringify(payload, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
  ]);
}

export async function closeDb(): Promise<void> {
  await pool?.end();
  pool = null;
}
