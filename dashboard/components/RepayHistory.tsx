"use client";

/* eslint-disable @next/next/no-img-element -- small local logo */

import { agentWhy, type EventRow } from "../lib/client";

type P = {
  amountUsdc?: string;
  healthFactor?: number;
  debtUsdc?: string;
  threshold?: number;
  after?: { healthFactor: number; debtUsdc: string; block: number } | null;
  reason?: string;
  simulatedFreeze?: boolean;
  txHashes?: string[];
  error?: string;
  agent?: { targetHealthFactor?: number } | null;
};

const STATUS: Record<string, { label: string; tone: string }> = {
  REPAY_REPAID: { label: "Repaid", tone: "on" },
  REPAY_DRY_RUN: { label: "Dry run", tone: "" },
  REPAY_REFUNDED: { label: "Failed, USDC returned", tone: "warn" },
  REPAY_FAILED: { label: "Failed", tone: "crit" },
  REPAY_SKIPPED: { label: "Skipped", tone: "" },
};
// A repaid result is always pull → approve → repay (→ return leftover); see src/repayExecutor.ts.
const TX_STEPS = ["Take USDC", "Approve Aave", "Repay on Aave", "Send back extra"];
const f3 = (n?: number) => (typeof n === "number" ? n.toFixed(3) : "—");
const amt = (s?: string) => (s ? `${Number(s).toFixed(2)}` : "—");

/** Every repay the guard attempted for this wallet: trigger, amounts, before/after, each transaction, and why. */
export function RepayHistory({ repays }: { repays: EventRow[] }) {
  const done = repays.filter((e) => e.type === "REPAY_REPAID");
  const total = done.reduce((s, e) => s + Number((e.payload as P).amountUsdc ?? 0), 0);
  return (
    <section className="g-sec" aria-labelledby="hist-h">
      <header className="g-sec-h">
        <h2 id="hist-h">Repay history</h2>
        <p className="g-sum">{done.length} repay{done.length === 1 ? "" : "s"}, {total.toFixed(2)} USDC paid into your Aave loan</p>
      </header>
      {repays.length === 0 ? (
        <p className="g-k">No repays yet. Each one shows up here with its health factor before and after, every transaction, and the agent&apos;s reasoning.</p>
      ) : (
        <ol className="g-hist">
          {repays.map((e) => {
            const p = e.payload as P;
            const s = STATUS[e.type] ?? { label: e.type, tone: "" };
            const why = agentWhy(e);
            const txs = p.txHashes ?? [];
            const trigger = p.simulatedFreeze
              ? "Demo: price freeze simulated"
              : p.reason?.startsWith("Manual")
                ? "Test run by the operator"
                : "Prices were frozen";
            return (
              <li key={e.id}>
                <div className="g-hist-top">
                  <time dateTime={e.created_at}>{new Date(e.created_at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
                  <span className={`g-chip ${s.tone}`}>{s.label}</span>
                  <span className="g-asset sm"><img src="/logos/aave.svg" alt="" width={18} height={18} />Aave V4 loan</span>
                  <span className="g-k">{trigger}</span>
                </div>
                <dl className="g-hist-kv">
                  <div><dt>Amount</dt><dd>{amt(p.amountUsdc)} USDC</dd></div>
                  <div><dt>Health factor</dt><dd>{f3(p.healthFactor)}{p.after && <> <span aria-label="to">→</span> <b>{f3(p.after.healthFactor)}</b></>}</dd></div>
                  <div><dt>Debt (USDC)</dt><dd>{amt(p.debtUsdc)}{p.after && <> <span aria-label="to">→</span> <b>{amt(p.after.debtUsdc)}</b></>}</dd></div>
                  <div><dt>Acts below</dt><dd>{typeof p.threshold === "number" ? p.threshold.toFixed(2) : "—"}{p.agent?.targetHealthFactor ? `, aimed for ${p.agent.targetHealthFactor.toFixed(2)}` : ""}</dd></div>
                </dl>
                {p.reason && <p className="g-hist-why">{p.reason.replace(/\.?$/, ".")}</p>}
                {p.error && <p className="g-hist-why crit">{p.error}</p>}
                {txs.length > 0 && (
                  <ul className="g-txs" aria-label="Transactions on Base">
                    {txs.map((h, i) => (
                      <li key={h}>
                        <a href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer">
                          {e.type === "REPAY_REPAID" ? TX_STEPS[i] ?? `Tx ${i + 1}` : `Tx ${i + 1}`}
                          <span className="g-mono">{h.slice(0, 8)}…</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {why && (
                  <details className="g-why">
                    <summary>Agent reasoning · {why.model}</summary>
                    <p>{why.reasoning}</p>
                    {why.note && <p className="g-k">Guardrail: {why.note}</p>}
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
