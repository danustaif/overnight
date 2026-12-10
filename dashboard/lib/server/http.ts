import { NextResponse } from "next/server";
import { sessionAddress, isAdmin } from "./session";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/**
 * CSRF guard for state-changing requests. SameSite=Lax cookies already stop most cross-site
 * POSTs; this also rejects any request whose Origin isn't this host.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

type Guard = { address: string } | { response: NextResponse };

export async function requireUser(request: Request, { mutation = false } = {}): Promise<Guard> {
  if (mutation && !sameOrigin(request)) return { response: error("Cross-origin request rejected", 403) };
  const address = await sessionAddress();
  if (!address) return { response: error("Sign in with your wallet first", 401) };
  return { address };
}

export async function requireAdmin(request: Request, opts = { mutation: false }): Promise<Guard> {
  const guard = await requireUser(request, opts);
  if ("response" in guard) return guard;
  if (!isAdmin(guard.address)) return { response: error("Admins only", 403) };
  return guard;
}
