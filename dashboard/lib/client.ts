import { createSiweMessage } from "viem/siwe";
import { base } from "viem/chains";
import type { Address } from "viem";

export async function postJson<T = unknown>(url: string, body: unknown = {}): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Turns wallet/viem errors into one plain sentence. */
export function errorMessage(err: unknown): string {
  const e = err as { name?: string; shortMessage?: string; message?: string };
  if (e?.name === "UserRejectedRequestError" || /user (rejected|denied)/i.test(e?.message ?? "")) {
    return "You cancelled the request in your wallet.";
  }
  return (e?.shortMessage ?? e?.message ?? "Something went wrong.").split("\n")[0];
}

/** Sign-In With Ethereum: proves wallet ownership to our API. Signs a message only, no transaction. */
export async function signIn(address: Address, signMessage: (args: { message: string }) => Promise<`0x${string}`>) {
  const { nonce } = await fetch("/api/auth/nonce").then((r) => r.json());
  const message = createSiweMessage({
    domain: window.location.host,
    address,
    statement: "Sign in to Overnight Guardian. This only proves you own this wallet: it does not move funds or approve anything.",
    uri: window.location.origin,
    version: "1",
    chainId: base.id,
    nonce,
    issuedAt: new Date(),
    expirationTime: new Date(Date.now() + 10 * 60 * 1000),
  });
  const signature = await signMessage({ message });
  await postJson("/api/auth/verify", { message, signature });
}

type Eip1193 = { request(args: { method: string; params?: unknown }): Promise<unknown> };
type WalletConnectResult = {
  accounts: { address: string; capabilities?: { signInWithEthereum?: { message: string; signature: `0x${string}` } } }[];
};

/**
 * "Sign in with Base" (Base Account, now Coinbase Wallet SDK): connect and Sign-In With Ethereum
 * in one wallet_connect request, per docs.cdp.coinbase.com/coinbase-wallet/framework-integrations/wagmi/sign-in-with-base.
 * The nonce comes from our own /api/auth/nonce, so /api/auth/verify checks it exactly like any other sign-in.
 */
export async function signInWithBase(connect: () => Promise<unknown>, getProvider: () => Promise<unknown>) {
  const { nonce } = await fetch("/api/auth/nonce").then((r) => r.json());
  await connect();
  const provider = (await getProvider()) as Eip1193;
  const result = (await provider.request({
    method: "wallet_connect",
    params: [{ version: "1", capabilities: { signInWithEthereum: { nonce, chainId: `0x${base.id.toString(16)}` } } }],
  })) as WalletConnectResult;
  const siwe = result.accounts?.[0]?.capabilities?.signInWithEthereum;
  if (!siwe) throw new Error("Your wallet didn't return a sign-in signature.");
  await postJson("/api/auth/verify", { message: siwe.message, signature: siwe.signature });
}

export type EventRow = { id: string; type: string; payload: Record<string, unknown>; created_at: string };

/** The agent's reasoning behind an event, when Claude made the call (null for rule-only events). */
export function agentWhy(e: EventRow): { model: string; reasoning: string; note?: string } | null {
  const p = e.payload as {
    agent?: { model?: string; reasoning?: string } | null;
    model?: string;
    reasoning?: string;
    sizing?: { note?: string };
  };
  const reasoning = p.agent?.reasoning ?? (e.type === "AGENT_ASSESSMENT" ? p.reasoning : undefined);
  if (!reasoning) return null;
  return { model: p.agent?.model ?? p.model ?? "Claude", reasoning, note: p.sizing?.note };
}

/** Plain-language line for one activity event. */
export function describeEvent(e: EventRow): string {
  const p = e.payload as Record<string, string | number | boolean | undefined>;
  const demo = p.simulatedFreeze ? " Demo: price freeze simulated by the operator." : "";
  // Why it acted, as the worker recorded it; falls back to the bare health factor.
  const hf = typeof p.reason === "string"
    ? ` ${p.reason.replace(/\.$/, "")}.`
    : typeof p.healthFactor === "number" ? ` Health factor was ${p.healthFactor.toFixed(3)}.` : "";
  switch (e.type) {
    case "REGISTERED":
      return `Protection turned on with a ${p.budgetUsdc} USDC budget.`;
    case "RESUMED":
      return `Protection turned back on. Budget ${p.budgetUsdc} USDC.`;
    case "SETTINGS_CHANGED":
      if (p.enabled === false) return "Protection paused.";
      if (p.enabled === true) return "Protection resumed.";
      return `Safety threshold set to ${p.safetyThreshold}.`;
    case "REPAY_REPAID":
      return `Repaid ${p.amountUsdc} USDC of your debt.${hf}${demo}`;
    case "REPAY_DRY_RUN":
      return `Would have repaid ${p.amountUsdc} USDC. Dry run, nothing was sent.${hf}${demo}`;
    case "REPAY_REFUNDED":
      return `A repay of ${p.amountUsdc} USDC failed. The USDC was returned to your wallet.${demo}`;
    case "REPAY_FAILED":
      return `A repay of ${p.amountUsdc} USDC failed: ${p.error}`;
    case "REPAY_SKIPPED":
      return "A repay was needed, but there was no debt, budget or USDC balance to use.";
    case "CHECK_ERROR":
      return `Couldn't check your position: ${p.message}`;
    case "AGENT_ASSESSMENT":
      return `Agent check: ${p.summary}${demo}`;
    case "DEMO_OVERRIDE":
      return p.simulateFreeze ? "Demo mode on: the operator is simulating a price freeze for this wallet." : "Demo mode off.";
    default:
      return e.type;
  }
}
