import type { Metadata } from "next";
import Link from "next/link";
import { AGENT } from "../../../lib/contracts";

export const metadata: Metadata = {
  title: "About | Overnight",
  description: "Overnight is a weekend guard for stock-backed loans on Aave V4, on Base.",
};

const tx = (h: string, label: string) => (
  <a href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer">{label}</a>
);

export default function About() {
  return (
    <main className="prose">
      <h1>About Overnight</h1>
      <p className="prose-lede">
        Overnight is a weekend guard for stock-backed loans on Aave V4. While stock prices are frozen, an AI agent watches
        your loan and repays a little of it from a USDC budget you set, so the Sunday-night reopening is less likely to
        liquidate you.
      </p>

      <h2>The problem</h2>
      <p>
        On Base, Aave V4&apos;s Equities Hub lets you borrow USDC against Coinbase tokenized stocks such as AAPLc, NVDAc and
        TSLAc. Aave prices them with Chainlink feeds that follow the US stock market. From Friday 8pm to Sunday 8pm New
        York time, and on NYSE holidays, those feeds stop updating and hold Friday&apos;s close.
      </p>
      <p>
        Your loan doesn&apos;t stop. Interest keeps adding to your debt and liquidations stay on. When prices update on
        Sunday night they can move in one jump, straight past your liquidation point, and it happens while most people are
        asleep.
      </p>

      <h2>What Overnight does</h2>
      <p>
        Every 5 minutes it checks each signed-up loan. If prices are frozen and your health factor is below the line you
        chose, it takes a small amount of USDC from your approved budget and repays part of your debt. A lower debt means
        more room before liquidation when prices move again.
      </p>
      <ul>
        <li>
          <b>It works with Aave, not around it.</b> Your loan stays on Aave V4. The repay goes in through Aave&apos;s own
          GiverPositionManager, which can repay or add collateral and nothing else.
        </li>
        <li>
          <b>It never holds your money.</b> Your USDC stays in your wallet as an allowance until the moment of a repay.
          Set it to zero and the agent can&apos;t move anything.
        </li>
        <li>
          <b>An AI agent decides, code sets the limits.</b> Claude (by Anthropic) looks at the real price feeds, recent
          volatility and your cushion, and proposes how much to repay. Fixed code and a Coinbase wallet policy limit what
          it can actually do.
        </li>
        <li>
          <b>Everything is visible.</b> Each repay shows up in your history with the health factor before and after, every
          transaction, and the agent&apos;s reasoning.
        </li>
      </ul>

      <h2>Live on Base mainnet</h2>
      <p>
        The agent wallet is{" "}
        <a href={`https://basescan.org/address/${AGENT}`} target="_blank" rel="noreferrer">{AGENT}</a>. Its first protective
        repay paid 0.25 USDC into a real NVDAc-backed loan and lifted the health factor from 1.75 to 4.66 (
        {tx("0x1256b646574c882e2662468b1503c85cdb8f6af16059e5f6102d1fca2ee80a6a", "the repay")}). It ran on a weekday under a
        simulated freeze, and it is labelled as one. A later run of the final version repaid in exactly three transactions:{" "}
        {tx("0xbe16e6797e2271a8a451d9f3f498f4630d4fb453ca7bdc64c6575d1fa69b617b", "take USDC")},{" "}
        {tx("0x0631353759e8209de3e2e90f636ba1920a7cf766389056dae142a66496528b94", "approve Aave")},{" "}
        {tx("0xdc5f0918e3343d15f6172553703eb9d2f5a0ff47c01919b72db4abbc586fe025", "repay")}.
      </p>

      <h2>Where it is going</h2>
      <ul>
        <li><b>Live:</b> the repay guard for Aave V4&apos;s Equities Hub, and one view of every tokenized stock in your wallet, on Aave and in Aerodrome pools.</li>
        <li><b>Next:</b> Aerodrome liquidity. Stock/USDC pools keep trading while the market is shut; warn before the reopen, then one-tap withdraw.</li>
        <li><b>Next:</b> other lenders on Base, such as Morpho and Moonwell markets, once they accept tokenized stocks as collateral.</li>
        <li><b>Later:</b> Telegram and push alerts when the guard acts or your budget runs low.</li>
      </ul>

      <h2>Who built it</h2>
      <p>
        Overnight was built from scratch for Base&apos;s Stocksmaxxing hackathon, Agentic Stock Finance track. The code is
        open source under the MIT license on{" "}
        <a href="https://github.com/danustaif/overnight" target="_blank" rel="noreferrer">GitHub</a>. It is experimental and
        unaudited, not available to US persons, and not affiliated with Aave, Coinbase, Chainlink or Aerodrome.
      </p>
      <p>
        Read <Link href="/docs">the docs</Link> to set it up, or <Link href="/risk">the risks</Link> before you do.
      </p>
    </main>
  );
}
