import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE = "og_session";
export const NONCE_COOKIE = "og_nonce";
export const SESSION_TTL_SECONDS = 24 * 60 * 60;
export const NONCE_TTL_SECONDS = 10 * 60;

function secret(): Buffer {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters");
  return Buffer.from(s);
}

const mac = (body: string) => createHmac("sha256", secret()).update(body).digest("base64url");

/** `<base64url(json)>.<hmac>`, with an `exp` (unix seconds) inside the signed body. */
export function sign(payload: Record<string, unknown>, ttlSeconds: number): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString("base64url");
  return `${body}.${mac(body)}`;
}

export function verify<T extends Record<string, unknown>>(token: string | undefined): T | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(mac(body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as T & { exp: number };
    return payload.exp > Math.floor(Date.now() / 1000) ? payload : null;
  } catch {
    return null;
  }
}

export const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge,
});

/** Lowercase address of the signed-in wallet, or null. */
export async function sessionAddress(): Promise<string | null> {
  const session = verify<{ address: string }>((await cookies()).get(SESSION_COOKIE)?.value);
  return session?.address ?? null;
}

export function isAdmin(address: string | null): boolean {
  if (!address) return false;
  const admins = (process.env.ADMIN_ADDRESSES ?? "").toLowerCase().split(",").map((a) => a.trim()).filter(Boolean);
  return admins.includes(address.toLowerCase());
}
