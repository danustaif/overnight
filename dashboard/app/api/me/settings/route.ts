import { json, error, requireUser } from "../../../../lib/server/http";
import { getUser, updateUser, logEvent } from "../../../../lib/server/db";
import { THRESHOLD_MIN, THRESHOLD_MAX } from "../../../../lib/contracts";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await requireUser(request, { mutation: true });
  if ("response" in guard) return guard.response;

  const body = await request.json().catch(() => null);
  const enabled = body?.enabled;
  const safetyThreshold = body?.safetyThreshold;
  if (enabled !== undefined && typeof enabled !== "boolean") return error("enabled must be true or false", 400);
  if (
    safetyThreshold !== undefined &&
    (typeof safetyThreshold !== "number" || !(safetyThreshold >= THRESHOLD_MIN && safetyThreshold <= THRESHOLD_MAX))
  ) {
    return error(`Threshold must be between ${THRESHOLD_MIN} and ${THRESHOLD_MAX}`, 400);
  }
  if (enabled === undefined && safetyThreshold === undefined) return error("Nothing to change", 400);

  if (!(await getUser(guard.address))) return error("Enable protection first", 404);
  await updateUser(guard.address, { enabled, safetyThreshold });
  await logEvent(guard.address, "SETTINGS_CHANGED", { enabled, safetyThreshold });
  return json({ user: await getUser(guard.address) });
}
