import type { Metadata } from "next";
import Link from "next/link";
import { AGENT, GIVER, SPOKE, USDC, MAX_REPAY_PER_TX_USD, THRESHOLD_MIN, THRESHOLD_MAX, THRESHOLD_DEFAULT } from "../../../lib/contracts";

export const metadata: Metadata = {
  title: "Docs | Overnight",
  description: "How to set up Overnight, how the guard decides, and what it can and can't do.",
};

const REPO = "https://github.com/danustaif/overnight";
const scan = (a: string) => (
  <a className="g-mono" href={`https://basescan.org/address/${a}`} target="_blank" rel="noreferrer">{a}</a>
);

export default function Docs() {
  return (
    <main className="prose">
      <h1>Docs</h1>
      <p className="prose-lede">Everything you need to set up the guard and understand what it does with your loan.</p>

      <nav className="toc" aria-label="On this page">
        <a href="#start">Getting started</a>
        <a href="#decide">How the guard decides</a>
        <a href="#app">What you see</a>
        <a href="#safety">Safety</a>
        <a href="#contracts">Contracts</a>
        <a href="#faq">FAQ</a>
        <a href="#dev">For developers</a>
      </nav>

      <h2 id="start">Getting started</h2>
      <p>You need a loan on Aave V4&apos;s Equities Hub on Base (tokenized stocks supplied, USDC borrowed) and some USDC in the same wallet.</p>
      <ol>
        <li><b>Connect and sign in.</b> Use Sign in with Base or any browser wallet, then sign a short message. It isn&apos;t a transaction and costs nothing.</li>
        <li><b>Allow Aave to accept repays.</b> One transaction approves Aave&apos;s own GiverPositionManager on your position. It can repay your debt or add collateral. It can&apos;t withdraw your stocks or borrow.</li>
        <li><b>Set a budget.</b> One transaction approves an amount of USDC the agent may use. The USDC stays in your wallet until a repay needs it.</li>
        <li><b>Choose your line and turn it on.</b> Pick the health factor below which the guard steps in (default {THRESHOLD_DEFAULT.toFixed(2)}, anything from {THRESHOLD_MIN} to {THRESHOLD_MAX}). A higher line acts earlier.</li>
      </ol>
      <p><Link href="/app">Open the app</Link> to start.</p>

      <h2 id="decide">How the guard decides</h2>
      <h3>When it acts</h3>
      <p>It checks every 5 minutes. It repays only when both are true:</p>
      <ul>
        <li>stock prices are frozen: Friday 8pm to Sunday 8pm New York time, or an NYSE holiday;</li>
        <li>your health factor is below your line.</li>
      </ul>
      <p>
        While prices are live it does nothing, because you can react yourself. When you are close to your line during a
        freeze, the agent writes an assessment for you but moves nothing.
      </p>
      <h3>How much it repays</h3>
      <p>
        The agent (Claude, by Anthropic) reads the Chainlink feeds Aave prices your stocks with, how much they moved
        recently, how big a jump the reopen could bring, and how many hours are left. It proposes a target health factor
        and explains why. Then fixed rules decide the final amount:
      </p>
      <table>
        <thead><tr><th scope="col">Rule</th><th scope="col">Limit</th></tr></thead>
        <tbody>
          <tr><td>Below your line it must repay</td><td>at least 2 USDC</td></tr>
          <tr><td>Highest target it may aim for</td><td>health factor 3</td></tr>
          <tr><td>Per transaction</td><td>{MAX_REPAY_PER_TX_USD} USDC</td></tr>
          <tr><td>Never more than</td><td>your debt, your budget, or your USDC balance</td></tr>
          <tr><td>If the AI is unavailable</td><td>repays 2 USDC at a time</td></tr>
        </tbody>
      </table>
      <p>It repeats on the next check while you are still below your line, until the budget runs out.</p>
      <h3>How a repay happens</h3>
      <p>
        Three transactions from the agent wallet: take the USDC from your allowance, approve Aave&apos;s Giver, and repay
        your debt through it. If a step fails, any USDC taken is sent back to you.
      </p>

      <h2 id="app">What you see in the app</h2>
      <ul>
        <li><b>Guard status:</b> on or off, your health factor, how far prices can fall before liquidation, whether prices are frozen, and your budget left.</li>
        <li><b>Your stocks on Base:</b> every tokenized stock in your wallet, supplied on Aave V4, or in an Aerodrome pool, with its value. Only the Aave position can be liquidated, so only it is protected.</li>
        <li><b>Repay history:</b> each repay with what triggered it, the amount, health factor and debt before and after, every transaction on BaseScan, and the agent&apos;s reasoning.</li>
        <li><b>Adjust:</b> change your line or budget, pause, or turn it off and revoke both approvals in one go.</li>
      </ul>

      <h2 id="safety">Safety</h2>
      <p>Four separate limits stand between the agent and your money:</p>
      <ol>
        <li><b>Your allowance</b> caps the total. Set it to zero and nothing can move.</li>
        <li><b>Aave&apos;s Giver</b> can only repay or add collateral to your position.</li>
        <li>
          <b>The agent&apos;s wallet policy</b> at Coinbase allows exactly four calls (take USDC from a signed-up user,
          approve the Giver, repay that user&apos;s debt, send USDC back to that user), each up to {MAX_REPAY_PER_TX_USD} USDC.
          Coinbase refuses anything else before signing.
        </li>
        <li><b>The worker&apos;s own rules</b> above, which the AI can&apos;t override.</li>
      </ol>
      <p>
        You can revoke both approvals from any wallet or block explorer, without this site. See{" "}
        <Link href="/risk">risks and how to revoke</Link>.
      </p>

      <h2 id="contracts">Contracts</h2>
      <p>All on Base mainnet. Overnight deploys no contract of its own.</p>
      <table>
        <thead><tr><th scope="col">What</th><th scope="col">Address</th></tr></thead>
        <tbody>
          <tr><td>Overnight agent (Coinbase server wallet)</td><td>{scan(AGENT)}</td></tr>
          <tr><td>Aave V4 Equities Hub spoke</td><td>{scan(SPOKE)}</td></tr>
          <tr><td>Aave V4 GiverPositionManager</td><td>{scan(GIVER)}</td></tr>
          <tr><td>USDC</td><td>{scan(USDC)}</td></tr>
        </tbody>
      </table>

      <h2 id="faq">FAQ</h2>
      <dl className="faq">
        <dt>Can it stop me from being liquidated?</dt>
        <dd>No. It lowers your debt before prices move, which gives you more room. A big enough jump on Sunday night can still liquidate you.</dd>
        <dt>Does it ever sell my stocks?</dt>
        <dd>No. It only repays USDC debt. Your stocks stay supplied on Aave.</dd>
        <dt>What does it cost?</dt>
        <dd>Nothing beyond the USDC it repays into your own loan. The network fees for its transactions are paid by the operator.</dd>
        <dt>What about my stocks in Aerodrome pools or my wallet?</dt>
        <dd>The app shows them so you see everything in one place. They can&apos;t be liquidated, so the guard doesn&apos;t act on them yet. Aerodrome is on the roadmap.</dd>
        <dt>What happens if the guard service is down?</dt>
        <dd>Nothing moves. The app shows the service as offline, and your loan is exactly as it would be without Overnight.</dd>
        <dt>Can I use it from the US?</dt>
        <dd>No. Overnight is not available to US persons.</dd>
      </dl>

      <h2 id="dev">For developers</h2>
      <p>
        The code and the technical docs are on <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>:{" "}
        <a href={`${REPO}/blob/main/docs/architecture.md`} target="_blank" rel="noreferrer">architecture</a>,{" "}
        <a href={`${REPO}/blob/main/docs/agent.md`} target="_blank" rel="noreferrer">the agent</a>,{" "}
        <a href={`${REPO}/blob/main/docs/security.md`} target="_blank" rel="noreferrer">security model</a>,{" "}
        <a href={`${REPO}/blob/main/docs/onchain.md`} target="_blank" rel="noreferrer">on-chain integration</a>,{" "}
        <a href={`${REPO}/blob/main/docs/data-and-api.md`} target="_blank" rel="noreferrer">data and API</a> and{" "}
        <a href={`${REPO}/blob/main/docs/operations.md`} target="_blank" rel="noreferrer">running it</a>.
      </p>
    </main>
  );
}
