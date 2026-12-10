import { json } from "../../../lib/server/http";
import { getControl, db } from "../../../lib/server/db";
import { oracleFrozenNow } from "../../../lib/server/chain";
import { AGENT } from "../../../lib/contracts";

export const dynamic = "force-dynamic";

type Heartbeat = { agent: string; dryRun: boolean; killed: boolean; intervalSeconds: number; at: string };

/** Public, unauthenticated: is the service actually running? */
export async function GET() {
  const [heartbeat, kill, active] = await Promise.all([
    getControl<Heartbeat>("worker_heartbeat"),
    getControl<{ killed: boolean }>("kill_switch"),
    db().query<{ n: string }>("SELECT count(*)::text AS n FROM users WHERE enabled"),
  ]);
  const hb = heartbeat?.value;
  const ageSeconds = hb ? (Date.now() - new Date(hb.at).getTime()) / 1000 : null;
  return json({
    agent: AGENT,
    agentMismatch: hb ? hb.agent.toLowerCase() !== AGENT.toLowerCase() : false,
    workerOnline: ageSeconds !== null && ageSeconds < (hb!.intervalSeconds ?? 300) * 2 + 60,
    workerLastSeen: hb?.at ?? null,
    dryRun: hb?.dryRun ?? null,
    killed: kill?.value.killed === true,
    oracleFrozen: oracleFrozenNow(),
    activeUsers: Number(active.rows[0].n),
  });
}
