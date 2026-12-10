import { cookies } from "next/headers";
import { json, error, sameOrigin } from "../../../../lib/server/http";
import { SESSION_COOKIE } from "../../../../lib/server/session";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return error("Cross-origin request rejected", 403);
  (await cookies()).delete(SESSION_COOKIE);
  return json({ ok: true });
}
