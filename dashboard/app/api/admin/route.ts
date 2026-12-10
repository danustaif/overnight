import { json, error, requireAdmin } from "../../../lib/server/http";
import { listUsers, recentEvents, setControl, getUser, updateUser, logEvent } from "../../../lib/server/db";
import { THRESHOLD_MIN, THRESHOLD_MAX } from "../../../lib/contracts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;
  const [users, events] = await Promise.all([listUsers(), recentEvents(null, 50)]);
  return json({ users, events });
}

/**
 * { action: "kill" | "resume" }                                   global kill switch
 * { action: "simulate", address, simulateFreeze, safetyThreshold? } demo override for ONE user (SOT 4.4).
 *   Every repay it causes is logged with simulatedFreeze: true, so it can't pass as a real freeze.
 */
export async function POST(request: Request) {
  const guard = await requireAdmin(request, { mutation: true });
  if ("response" in guard) return guard.response;
  const body = await request.json().catch(() => null);

  if (body?.action === "kill" || body?.action === "resume") {
    const killed = body.action === "kill";
    await setControl("kill_switch", { killed, by: guard.address });
    await logEvent(null, killed ? "KILL_SWITCH_ON" : "KILL_SWITCH_OFF", { by: guard.address });
    return json({ killed });
  }

  if (body?.action === "simulate") {
    const address = typeof body.address === "string" ? body.address.toLowerCase() : "";
    if (!(await getUser(address))) return error("Unknown user", 404);
    if (typeof body.simulateFreeze !== "boolean") return error("simulateFreeze must be true or false", 400);
    const t = body.safetyThreshold;
    if (t !== undefined && (typeof t !== "number" || !(t >= THRESHOLD_MIN && t <= THRESHOLD_MAX))) {
      return error(`Threshold must be between ${THRESHOLD_MIN} and ${THRESHOLD_MAX}`, 400);
    }
    await updateUser(address, { simulateFreeze: body.simulateFreeze, safetyThreshold: t });
    await logEvent(address, "DEMO_OVERRIDE", { simulateFreeze: body.simulateFreeze, safetyThreshold: t, by: guard.address });
    return json({ user: await getUser(address) });
  }

  return error("Unknown action", 400);
}
