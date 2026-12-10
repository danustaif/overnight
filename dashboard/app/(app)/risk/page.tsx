import type { Metadata } from "next";
import { AGENT, GIVER, SPOKE, USDC, MAX_REPAY_PER_TX_USD } from "../../../lib/contracts";

export const metadata: Metadata = { title: "Risks and how to revoke | Overnight Guardian" };

const scan = (a: string) => (
  <a href={`https://basescan.org/address/${a}`} target="_blank" rel="noreferrer">
    {a}
  </a>
);

export default function Risk() {
  return (
    <main className="prose">
      <h1>Risks, limits, and how to revoke</h1>

      <h2>What Overnight Guardian does</h2>
      <p>
        It checks your Aave V4 Equities Hub position on Base every 5 minutes. When tokenized stock prices are frozen
        (Friday 8pm to Sunday 8pm New York time, and NYSE holidays) and your health factor is below the threshold you
        chose, it pulls USDC from your approved budget and repays part of your USDC debt. It repeats on the next check if
        you&apos;re still below the threshold, until your budget runs out.
      </p>

      <h2>How the agent decides</h2>
      <p>
        Before a repay, the agent reads the same Chainlink price feeds Aave uses for your collateral, measures how much
        each stock has moved recently, and estimates how far its price could jump when trading resumes. An AI model
        (Claude, by Anthropic) weighs that against your loan&apos;s cushion and your budget and picks how far to restore your
        health factor. It also explains why, in your activity list.
      </p>
      <p>
        The model never holds keys or sends transactions. Fixed code decides what it may do: it acts only while prices are
        frozen, it can&apos;t skip a repay when you&apos;re below your threshold (at least 2 USDC), it can&apos;t aim above a
        health factor of 3, and every repay is still capped by your debt, your budget, and {MAX_REPAY_PER_TX_USD} USDC per
        transaction. Above your threshold it only writes an assessment and moves nothing. If the model is unavailable, the
        guard falls back to repaying 2 USDC at a time.
      </p>

      <h2>What it can&apos;t do</h2>
      <ul>
        <li>It can&apos;t stop a price move. When prices update on Sunday night, a large gap can still liquidate you.</li>
        <li>It only spends the budget you approved. A small budget may not be enough to protect a large loan.</li>
        <li>It doesn&apos;t act while prices are live. During market hours, Aave prices update normally and you can react yourself.</li>
        <li>
          It reacts within about 5 minutes, not instantly, and only while the guard is running. Your position page shows
          whether the guard service is running and when it last checked your loan.
        </li>
        <li>
          It depends on Aave V4, Chainlink, Base, and Coinbase Developer Platform working as expected. Any of them can fail.
        </li>
      </ul>

      <h2>Who can move your funds</h2>
      <p>
        Nobody holds your USDC. You give the guard&apos;s wallet a USDC allowance, the same kind of approval you give any
        app. The guard&apos;s wallet is a Coinbase Developer Platform server wallet whose policy only accepts four
        transactions, each capped at {MAX_REPAY_PER_TX_USD} USDC: pulling USDC from a signed-up user, approving Aave&apos;s
        Giver position manager, repaying that user&apos;s debt through the Giver, and returning USDC to that user. Pausing
        protection removes your address from that policy.
      </p>

      <h2>How to revoke without this site</h2>
      <p>Both permissions live on Base, so you can remove them from any block explorer or wallet:</p>
      <ol>
        <li>
          On the USDC contract {scan(USDC)}, call <code>approve</code> with spender {scan(AGENT)} and amount <code>0</code>.
        </li>
        <li>
          On the Aave V4 spoke {scan(SPOKE)}, call <code>setUserPositionManager</code> with {scan(GIVER)} and{" "}
          <code>false</code>.
        </li>
      </ol>

      <h2>Who can use it</h2>
      <p>
        Overnight Guardian is not available to US persons, matching the eligibility of Aave&apos;s Equities Hub and the
        Coinbase tokenized stocks it protects. It is experimental software built for the Base Stocksmaxxing hackathon,
        provided as is, and is not financial advice.
      </p>
    </main>
  );
}
