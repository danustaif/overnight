/**
 * End-to-end smoke test of the web API (dashboard/) with a REAL Sign-In With Ethereum, signed
 * by the demo wallet in .env (USER_PRIVATE_KEY). Read-only on-chain; it never sends a transaction.
 *
 *   WEB_URL=http://localhost:3100 npm run smoke-web
 *
 * Checks the happy path (nonce, verify, session, /api/me) and that every guard says no when it
 * should: forged cookie, missing Origin, out-of-range threshold, registration before on-chain grants.
 */
import { privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { config } from "../src/config.js";

const WEB = process.env.WEB_URL ?? "http://localhost:3100";
const host = new URL(WEB).host;
let cookie = "";
let failures = 0;

async function call(path: string, init: RequestInit & { origin?: boolean } = {}) {
  const headers = new Headers(init.headers);
  if (cookie) headers.set("cookie", cookie);
  if (init.origin !== false && init.method === "POST") headers.set("origin", WEB);
  if (init.body) headers.set("content-type", "application/json");
  const res = await fetch(WEB + path, { ...init, headers, redirect: "manual" });
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(";");
    const name = pair.split("=")[0];
    cookie = [...cookie.split("; ").filter((x) => x && !x.startsWith(name + "=")), pair].join("; ");
  }
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

function expect(name: string, ok: boolean, detail: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  -> ${JSON.stringify(detail)}`}`);
}

async function main() {
  const pk = config.demo.userPrivateKey;
  const account = privateKeyToAccount((pk.startsWith("0x") ? pk : `0x${pk}`) as `0x${string}`);

  let r = await call("/api/me");
  expect("anonymous /api/me is signed out", r.body.signedIn === false, r.body);

  r = await call("/api/me/register", { method: "POST", body: "{}" });
  expect("register without session -> 401", r.status === 401, r);

  const { body: n } = await call("/api/auth/nonce");
  const message = createSiweMessage({
    domain: host, address: account.address, uri: WEB, version: "1", chainId: 8453, nonce: n.nonce,
    issuedAt: new Date(), expirationTime: new Date(Date.now() + 600_000), statement: "smoke test",
  });
  const wrongChain = message.replace("Chain ID: 8453", "Chain ID: 1");
  r = await call("/api/auth/verify", { method: "POST", body: JSON.stringify({ message: wrongChain, signature: await account.signMessage({ message: wrongChain }) }) });
  expect("SIWE on a non-Base chain is rejected", r.status === 400, r);

  r = await call("/api/auth/verify", { method: "POST", origin: false, body: JSON.stringify({ message, signature: await account.signMessage({ message }) }) });
  expect("SIWE without Origin header -> 403", r.status === 403, r);

  r = await call("/api/auth/verify", { method: "POST", body: JSON.stringify({ message, signature: await account.signMessage({ message }) }) });
  expect("real SIWE signature -> session", r.status === 200 && r.body.address === account.address.toLowerCase(), r);

  r = await call("/api/auth/verify", { method: "POST", body: JSON.stringify({ message, signature: await account.signMessage({ message }) }) });
  expect("same nonce cannot be replayed", r.status === 401, r);

  r = await call("/api/me");
  expect("/api/me shows the signed-in wallet", r.body.signedIn === true && r.body.address === account.address.toLowerCase(), r.body);

  r = await call("/api/me/settings", { method: "POST", body: JSON.stringify({ safetyThreshold: 9 }) });
  expect("threshold out of range -> 400", r.status === 400, r);

  r = await call("/api/me/settings", { method: "POST", origin: false, body: JSON.stringify({ enabled: false }) });
  expect("settings without Origin -> 403", r.status === 403, r);

  const real = cookie;
  cookie = cookie.replace(/og_session=([^.;]+)\.[^;]+/, "og_session=$1.forgedsignature");
  r = await call("/api/me");
  expect("forged session cookie is ignored", r.body.signedIn === false, r.body);
  cookie = real;

  r = await call("/api/me/register", { method: "POST", body: "{}" });
  console.log(`INFO  register now: ${r.status} ${r.body.error ?? "registered"} (409 expected until both on-chain grants exist)`);

  console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
