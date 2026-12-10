"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

type Position = { symbol: string; name: string; venue: "wallet" | "aave" | "aerodrome"; amount: number; usdc?: number; valueUsd: number | null };
type Data = { positions: Position[]; scanned: { aave: number; aerodromePools: string[] } };

const VENUE = { aave: "Aave V4 Equities Hub", aerodrome: "Aerodrome pool", wallet: "Wallet" } as const;
const usd = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 10 ? 2 : 0 }));
const qty = (n: number) => n.toLocaleString("en-US", { maximumSignificantDigits: 4 });

/**
 * Every tokenized stock this wallet holds on Base, by venue, with what Overnight does for each.
 * Only the Aave position can be liquidated during a price freeze, so only it is guarded.
 */
export function Positions({ address, hf, guarded, dropPct }: { address: Address; hf: number | null; guarded: boolean; dropPct: number | null }) {
  const q = useQuery<Data>({
    queryKey: ["positions", address],
    queryFn: () => fetch(`/api/positions?address=${address}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error()))),
    refetchInterval: 60_000,
  });
  const list = q.data?.positions ?? [];
  const total = list.reduce((s, p) => s + (p.valueUsd ?? 0), 0);
  const venues = new Set(list.map((p) => p.venue)).size;

  function condition(p: Position) {
    if (p.venue === "aave") {
      const health = hf === null ? "no debt" : `health factor ${hf.toFixed(2)}${dropPct !== null ? `, ${dropPct.toFixed(0)}% drop to liquidation` : ""}`;
      return guarded
        ? { chip: "Guarded", tone: "on", text: `Collateral for your USDC loan, ${health}.` }
        : { chip: "Not guarded", tone: "warn", text: `Collateral for your USDC loan, ${health}. Turn the guard on above.` };
    }
    if (p.venue === "aerodrome")
      return { chip: "Watch only", tone: "", text: `${qty(p.amount)} ${p.symbol} + ${qty(p.usdc ?? 0)} USDC as liquidity. No loan, so no liquidation; it can still trade against the Sunday gap.` };
    return { chip: "Idle", tone: "", text: "Sits in your wallet. Nothing borrowed against it." };
  }

  return (
    <section className="g-sec" aria-labelledby="pos-h">
      <header className="g-sec-h">
        <h2 id="pos-h">Your stocks on Base</h2>
        <p className="g-sum">
          {q.isLoading ? "Reading Base…" : q.isError ? "Couldn't read Base right now." : `${list.length} position${list.length === 1 ? "" : "s"} · ${venues} venue${venues === 1 ? "" : "s"} · ${usd(total)}`}
        </p>
      </header>
      {list.length > 0 && (
        <div className="g-tbl-wrap">
          <table className="g-tbl">
            <thead>
              <tr><th scope="col">Stock</th><th scope="col">Where</th><th scope="col" className="num">Amount</th><th scope="col" className="num">Value</th><th scope="col">Overnight</th></tr>
            </thead>
            <tbody>
              {list.map((p) => {
                const c = condition(p);
                return (
                  <tr key={`${p.venue}-${p.symbol}`}>
                    <th scope="row"><b>{p.symbol}</b><small>{p.name}</small></th>
                    <td>{VENUE[p.venue]}{p.venue === "aerodrome" && <small>{p.symbol}/USDC</small>}</td>
                    <td className="num">{qty(p.amount)}</td>
                    <td className="num">{usd(p.valueUsd)}</td>
                    <td><span className={`g-chip ${c.tone}`}>{c.chip}</span><small>{c.text}</small></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {q.data && list.length === 0 && <p className="g-k">No tokenized stocks in this wallet, on Aave V4 or in an Aerodrome pool.</p>}
      {q.data && (
        <p className="g-k g-scan">
          Checked live on Base: your wallet, all {q.data.scanned.aave} stocks on Aave V4&apos;s Equities Hub, and every Aerodrome stock pool that exists today
          ({q.data.scanned.aerodromePools.join(", ")} against USDC). Overnight guards Aave loans only: that is where a frozen price can liquidate you.
        </p>
      )}
    </section>
  );
}
