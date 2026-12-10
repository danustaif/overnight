import { cookies } from "next/headers";
import { parseSiweMessage } from "viem/siwe";
import { base } from "viem/chains";
import { json, error, sameOrigin } from "../../../../lib/server/http";
import { publicClient } from "../../../../lib/server/chain";
import { sign, verify, cookieOptions, NONCE_COOKIE, SESSION_COOKIE, SESSION_TTL_SECONDS } from "../../../../lib/server/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return error("Cross-origin request rejected", 403);
  const store = await cookies();
  const nonce = verify<{ nonce: string }>(store.get(NONCE_COOKIE)?.value)?.nonce;
  if (!nonce) return error("Sign-in expired, please try again", 401);

  const body = await request.json().catch(() => null);
  if (typeof body?.message !== "string" || typeof body?.signature !== "string") return error("Bad request", 400);

  const parsed = parseSiweMessage(body.message);
  if (parsed.chainId !== base.id) return error("Sign in on Base", 400);

  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  // Checks signature (EOA, or smart wallet via ERC-1271/6492), domain, nonce and time window.
  const valid = await publicClient
    .verifySiweMessage({ message: body.message, signature: body.signature, domain: host, nonce })
    .catch(() => false);
  if (!valid || !parsed.address) return error("Signature could not be verified", 401);

  const address = parsed.address.toLowerCase();
  store.delete(NONCE_COOKIE); // single use
  store.set(SESSION_COOKIE, sign({ address }, SESSION_TTL_SECONDS), cookieOptions(SESSION_TTL_SECONDS));
  return json({ address });
}
