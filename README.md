<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="dashboard/public/overnight-logo-dark.svg">
    <img src="dashboard/public/overnight-logo-light.svg" alt="Overnight" width="380">
  </picture>
</p>

# Overnight

**A weekend guard for stock-backed loans on Aave V4.** You borrow USDC against tokenized stocks
(AAPLc, NVDAc, TSLAc…) on Aave V4's Equities Hub on Base. Overnight is an AI agent beside that loan:
while the stock price feeds are frozen, it repays a little of your debt from a USDC budget you set,
through Aave's own `GiverPositionManager`. It is not a lender and never holds your funds; your
loan stays on Aave.

Built for Base "Stocks Maxxing Season", Agentic Stock Finance track.

**Live:** https://overnight-weld.vercel.app · **Agent on BaseScan:** [0x8722…1E01](https://basescan.org/address/0x87223ff1DB9854EF51e1f1F80226ea2F2A3B1E01)

## Documentation

| Doc | Read it for |
|---|---|
| [Architecture](docs/architecture.md) | Components, data flow, why it is shaped this way |
| [The agent](docs/agent.md) | Perceive → reason (Claude) → guardrails → act, with an example run |
| [Security model](docs/security.md) | Non-custodial layers, the CDP Policy, the repay sequence, web security |
| [On-chain integration](docs/onchain.md) | Contracts, addresses, every call, the oracle freeze schedule |
| [Data model and API](docs/data-and-api.md) | Database tables, event types, HTTP endpoints |
| [Running and operating](docs/operations.md) | Env vars, setup, deploy, scripts, tests, demo, troubleshooting |

## The problem

Aave V4's Equities Hub accepts Coinbase tokenized stocks (AAPLc, NVDAc, TSLAc…) as collateral for
USDC loans. Chainlink's equity feeds stop updating from Friday 20:00 to Sunday 20:00 New York time
and on NYSE holidays, holding Friday's close. Borrowing, interest and **liquidation keep running**.
A position can drift into liquidation from interest alone while its price can't move, and the
Sunday-night reopen can gap straight through it.

## What it does

Every 5 minutes a worker reads each signed-up user's health factor. If prices are frozen and the
health factor is below that user's threshold, it repays part of their USDC debt from a budget the
user approved. It never withdraws, borrows, or touches anything else.

## The agent

Each pass is a loop: **perceive → reason → guardrails → act**.

1. **Perceive** (`src/perception.ts`): reads the position on-chain, finds the Chainlink feed behind
   each collateral through Aave's oracle, measures recent volatility from its rounds, and estimates
   the 2-sigma move the reopen could gap by and the hours until prices resume.
2. **Reason** (`src/agentBrain.ts`): Claude (`claude-opus-5-5` via `@anthropic-ai/sdk`, structured
   output) decides to repay or hold and picks a target health factor, with its reasoning.
3. **Guardrails** (`src/decisionEngine.ts`): plain code bounds whatever the model proposes: target
   capped at 3, chunk floor, the user's threshold, debt, allowance and balance. Then the CDP Policy
   bounds it again. Without an API key the worker falls back to the fixed rule.
4. **Act** (`src/repayExecutor.ts`): pulls USDC, repays through Aave, returns any leftover.

Every decision, including the model's reasoning, is logged and shown in the dashboard's activity
log. Try it offline: `npm run agent-demo -- --hf 1.04 --debt 40 --budget 25 --reserve 5`.

## In the app

- **Your stocks on Base:** every tokenized stock the wallet holds, by venue (wallet, Aave V4
  collateral, Aerodrome liquidity), with its value and what Overnight does for it. Only the Aave
  position can be liquidated by a frozen price, so only it is guarded.
- **Repay history:** each repay with its trigger, amount, health factor and debt before → after
  (read at the repay's block), every transaction labelled on BaseScan, and the agent's reasoning.

## Non-custodial by construction

| Layer | What it enforces |
|---|---|
| **Your USDC allowance** | Your total budget. Funds stay in your wallet until a repay. Set it to 0 to stop everything. |
| **Aave V4 position manager** | Only Aave's governance-approved `GiverPositionManager` can act on your position, only to repay or supply, and only after you approve it. |
| **CDP Policy Engine** | The agent's Coinbase server wallet can sign exactly four transactions: pull USDC from a signed-up user, approve the Giver, repay that user's debt, return that user's USDC. Each ≤ 10 USDC. Everything else is rejected by Coinbase before signing. Verified with `npm run verify-policy` (12/12). |
| **Worker** | Pulls `min(chunk, your debt, your allowance, your balance)`, and returns anything left over if a step fails. |

## Architecture

```
 browser ──► dashboard/ (Next.js 16 on Vercel) ──► Postgres ◄── worker (src/, runs on your machine)
   │  wagmi: connect, approve, SIWE                 users, events,      │  CDP Server Wallet + Policy
   └─────────────── Base mainnet ◄─────────────────── control ───────────┘  (keys never leave this machine)
```

- `dashboard/`: landing page, position view, 4-step onboarding, settings, activity log, operator console.
  Sign-In With Ethereum (viem), HMAC-signed session cookies, Origin checks on every write, US geo-block.
- `src/`: the worker. Syncs the CDP Policy with the active-user list, checks every user, repays.
- `db/schema.sql`: shared schema.

## Run it locally

```bash
# 1. Database
docker run -d --name overnight-pg -e POSTGRES_USER=guardian \
  -e POSTGRES_PASSWORD=guardian_local_dev -e POSTGRES_DB=guardian \
  -p 127.0.0.1:5433:5432 -v overnight-pgdata:/var/lib/postgresql/data postgres:17-alpine

# 2. Worker
cp .env.example .env            # fill in CDP keys (+ ANTHROPIC_API_KEY for the agent)
npm install
npm run db:migrate
npm test                        # 31 unit tests
npm run verify-policy           # live CDP policy check, no gas
npm start                       # DRY_RUN=true by default

# 3. Web app
cd dashboard
cp .env.example .env.local      # DATABASE_URL, SESSION_SECRET, ADMIN_ADDRESSES
npm install
npm run build && PORT=3100 npm start
cd .. && WEB_URL=http://localhost:3100 npm run smoke-web   # real SIWE + every guard
```

## Scripts

| Command | What it does |
|---|---|
| `npm start` | The worker loop. `RUN_ONCE=true` for a single pass. |
| `npm run setup` | Bootstraps the agent wallet + policy. The worker keeps it in sync after that. |
| `npm run verify-policy -- 0xUser` | Simulates 12 accept/reject cases against the live CDP Policy. |
| `npm run smoke-web` | End-to-end web API test with a real SIWE signature. Read-only. |
| `npm run agent-demo` | Runs the agent on live oracle data with a hypothetical position. Sends nothing. |
| `npm run open-position` / `approve-guardian` | Owner demo wallet helpers. Preview by default, `-- --execute` to send. |

## Demo mode

On a weekday prices are live, so the guard correctly does nothing. For a demo, an operator can
turn on **Simulate freeze** for one wallet in `/admin`. Every repay it triggers is stored and
shown with `simulatedFreeze: true`, so a simulated repay can never pass as a real one.

## Roadmap

| Status | What |
|---|---|
| Live | Aave V4 Equities Hub: weekend and holiday repay guard on Base mainnet |
| Live | One view of every tokenized stock in a wallet: wallet, Aave V4, Aerodrome pools |
| Next | Aerodrome liquidity: stock/USDC pools keep trading while the market is shut. Warn before the Sunday reopen, then one-tap withdraw |
| Next | More lenders on Base (for example Morpho and Moonwell markets) once they list tokenized stocks as collateral |
| Later | Telegram and push alerts when the guard acts or the budget runs low |

## Known limits

- Polls every 5 minutes; reacts within one interval, only while the worker runs.
- Holidays are treated as whole calendar days.
- Gas for the agent's transactions is paid by the operator.
- The CDP Policy only constrains `sendEvmTransaction`; other signing operations are unused by the
  worker but not explicitly rejected.

## License

MIT, see [LICENSE](LICENSE).
