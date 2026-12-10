import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";

let pool: Pool | null = null;

// Lazy so `next build` never needs DATABASE_URL. One pool per Fluid instance, shared across
// concurrent requests; attachDatabasePool closes idle connections before the instance suspends.
export function db(): Pool {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    attachDatabasePool(pool);
  }
  return pool;
}

export type UserRow = {
  address: string;
  enabled: boolean;
  safety_threshold: string;
  simulate_freeze: boolean;
  last_health_factor: string | null;
  last_checked_at: string | null;
  last_status: string | null;
  created_at: string;
};

export async function getUser(address: string): Promise<UserRow | null> {
  const { rows } = await db().query<UserRow>("SELECT * FROM users WHERE address = $1", [address]);
  return rows[0] ?? null;
}

export async function registerUser(address: string): Promise<void> {
  await db().query(
    `INSERT INTO users (address) VALUES ($1)
     ON CONFLICT (address) DO UPDATE SET enabled = TRUE, updated_at = now()`,
    [address],
  );
}

export async function updateUser(address: string, fields: { enabled?: boolean; safetyThreshold?: number; simulateFreeze?: boolean }) {
  await db().query(
    `UPDATE users SET
       enabled = COALESCE($2, enabled),
       safety_threshold = COALESCE($3, safety_threshold),
       simulate_freeze = COALESCE($4, simulate_freeze),
       updated_at = now()
     WHERE address = $1`,
    [address, fields.enabled ?? null, fields.safetyThreshold ?? null, fields.simulateFreeze ?? null],
  );
}

export async function listUsers(): Promise<UserRow[]> {
  const { rows } = await db().query<UserRow>("SELECT * FROM users ORDER BY created_at DESC");
  return rows;
}

export type EventRow = { id: string; address: string | null; type: string; payload: Record<string, unknown>; created_at: string };

export async function recentEvents(address: string | null, limit = 25): Promise<EventRow[]> {
  const { rows } = address
    ? await db().query<EventRow>("SELECT * FROM events WHERE address = $1 ORDER BY id DESC LIMIT $2", [address, limit])
    : await db().query<EventRow>("SELECT * FROM events ORDER BY id DESC LIMIT $1", [limit]);
  return rows;
}

/** Every repay attempt for one wallet, newest first, separate from the activity feed so checks can't push them out. */
export async function repayEvents(address: string, limit = 50): Promise<EventRow[]> {
  const { rows } = await db().query<EventRow>(
    "SELECT * FROM events WHERE address = $1 AND type LIKE 'REPAY\\_%' ORDER BY id DESC LIMIT $2",
    [address, limit],
  );
  return rows;
}

export async function logEvent(address: string | null, type: string, payload: Record<string, unknown> = {}) {
  await db().query("INSERT INTO events (address, type, payload) VALUES ($1, $2, $3)", [address, type, JSON.stringify(payload)]);
}

export async function getControl<T>(key: string): Promise<{ value: T; updated_at: string } | null> {
  const { rows } = await db().query("SELECT value, updated_at FROM control WHERE key = $1", [key]);
  return rows[0] ?? null;
}

export async function setControl(key: string, value: unknown) {
  await db().query(
    `INSERT INTO control (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}
