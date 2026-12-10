"use client";

/* eslint-disable @next/next/no-img-element -- small local logos, nothing for next/image to optimise */
import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

type Position = { symbol: string; name: string; venue: "wallet" | "aave" | "aerodrome"; amount: number; usdc?: number; valueUsd: number | null };
type Data = { positions: Position[]; scanned: { aave: number; aerodromePools: string[] } };

const VENUE = {
  aave: { name: "Aave V4", logo: "/logos/aave.svg" },
  aerodrome: { name: "Aerodrome", logo: "/logos/aerodrome.png" },
  wallet: { name: "Your wallet", logo: null },
} as const;
const usd = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 10 ? 2 : 0 }));
const qty = (n: number) => n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
/** AAPLc → /logos/aapl.svg (the company's logo; the token is Coinbase's tokenized share). */
export const stockLogo = (symbol: string) => `/logos/${symbol.replace(/c$/, "").toLowerCase()}.svg`;

const WalletIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 9h18M16 14h2" />
  </svg>
);

/**
 * Every tokenized stock this wallet holds on Base, by venue, with what Overnight does for each.
 * Only the Aave position can be liquidated during a price freeze, so only it is protected.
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

  function status(p: Position) {
    if (p.venue === "aave") {
      const risk = hf === null
        ? "You have no debt right now."
        : `Health factor ${hf.toFixed(2)}${dropPct !== null ? `: the price would have to fall ${dropPct.toFixed(0)}% to liquidate it` : ""}.`;
      return guarded
        ? { chip: "Protected", tone: "on", text: `Backs your USDC loan. ${risk}` }
        : { chip: "Not protected", tone: "warn", text: `Backs your USDC loan. ${risk} Turn the guard on above.` };
    }
    if (p.venue === "aerodrome")
      return { chip: "Watched", tone: "", text: `In a liquidity pool with ${qty(p.usdc ?? 0)} USDC. It can't be liquidated, but it keeps trading while the market is closed.` };
    return { chip: "Safe", tone: "", text: "In your wallet. Nothing is borrowed against it." };
  }

  return (
    <section className="g-sec" aria-labelledby="pos-h">
      <header className="g-sec-h">
        <h2 id="pos-h">Your stocks on Base</h2>
        <p className="g-sum">
          {q.isLoading ? "Reading Base…" : q.isError ? "Couldn't read Base right now." : `${list.length} position${list.length === 1 ? "" : "s"} in ${venues} place${venues === 1 ? "" : "s"}, worth ${usd(total)}`}
        </p>
      </header>
      {list.length > 0 && (
        <div className="g-tbl-wrap">
          <table className="g-tbl">
            <thead>
              <tr><th scope="col">Stock</th><th scope="col">Where</th><th scope="col" className="num">Amount</th><th scope="col" className="num">Value</th><th scope="col">Status</th></tr>
            </thead>
            <tbody>
              {list.map((p) => {
                const s = status(p);
                const v = VENUE[p.venue];
                return (
                  <tr key={`${p.venue}-${p.symbol}`}>
                    <th scope="row">
                      <span className="g-asset">
                        <span className="g-logo"><img src={stockLogo(p.symbol)} alt="" width={20} height={20} /></span>
                        <span><b>{p.name}</b><small>{p.symbol}</small></span>
                      </span>
                    </th>
                    <td>
                      <span className="g-asset">
                        <span className="g-logo">{v.logo ? <img src={v.logo} alt="" width={28} height={28} className="full" /> : <WalletIcon />}</span>
                        <span>{v.name}{p.venue === "aerodrome" && <small>{p.symbol}/USDC pool</small>}{p.venue === "aave" && <small>Equities Hub</small>}</span>
                      </span>
                    </td>
                    <td className="num">{qty(p.amount)}</td>
                    <td className="num">{usd(p.valueUsd)}</td>
                    <td><span className={`g-chip ${s.tone}`}>{s.chip}</span><small>{s.text}</small></td>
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
          We check your wallet, all {q.data.scanned.aave} stocks on Aave V4, and every Aerodrome stock pool ({q.data.scanned.aerodromePools.join(", ")}).
          Overnight protects Aave loans only, because that is where a frozen price can get you liquidated.
        </p>
      )}
    </section>
  );
}
