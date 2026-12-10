# Running and operating

## Requirements

- Node.js 20+
- Postgres 15+ (Docker locally, Neon on Vercel)
- A Coinbase Developer Platform account: API key and wallet secret for the Server Wallet
- An Anthropic API key (optional: without it the agent falls back to the fixed rule)
- For the web app: a browser wallet or a Base Account on Base mainnet

## Environment variables

### Worker (`.env`, operator machine only)

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `CDP_API_KEY_ID`, `CDP_API_KEY_SECRET`, `CDP_WALLET_SECRET` | yes | | CDP Server Wallet credentials. Never put these on Vercel. |
| `CDP_NETWORK` | | `base` | |
| `DATABASE_URL` | yes | | Same database as the web app |
| `DRY_RUN` | | `true` | Must be exactly `false` to send real transactions |
| `MAX_REPAY_PER_TX_USD` | | `10` | Per-transaction cap, written into the CDP Policy. Keep equal to `MAX_REPAY_PER_TX_USD` in `dashboard/lib/contracts.ts`. |
| `POLL_INTERVAL_SECONDS` | | `300` | Time between ticks |
| `BASE_RPC_URL` | | viem public RPC | A dedicated RPC is recommended in production |
| `ANTHROPIC_API_KEY` | | | Enables the Claude agent |
| `AGENT_MODEL` | | `claude-opus-5-5` | |
| `AGENT_LLM` | | | `off` forces the fixed rule |
| `RUN_ONCE` | | | `true` runs a single tick and exits |
| `MONITORED_USER_ADDRESS`, `USER_PRIVATE_KEY`, `SUPPLY_*`, `BORROW_USDC_AMOUNT` | demo scripts only | | The operator's own **demo** wallet. Never a main wallet. |

### Web app (`dashboard/.env.local`, or Vercel project settings)

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Set automatically by the Neon Marketplace integration on Vercel |
| `SESSION_SECRET` | yes | ≥ 32 random characters (`openssl rand -base64 48`); signs session and nonce cookies |
| `ADMIN_ADDRESSES` | | Comma-separated wallets allowed into `/admin` |
| `BASE_RPC_URL` | | Server-side reads |

## Local setup

```bash
# Database
docker run -d --name overnight-pg -e POSTGRES_USER=guardian \
  -e POSTGRES_PASSWORD=guardian_local_dev -e POSTGRES_DB=guardian \
  -p 127.0.0.1:5433:5432 postgres:17-alpine

# Worker
cp .env.example .env          # fill in CDP keys, optionally ANTHROPIC_API_KEY
npm install
npm run db:migrate
npm run setup                 # creates the agent wallet and its policy
npm start                     # dry run by default

# Web app
cd dashboard
cp .env.example .env.local
npm install
npm run build && PORT=3100 npm start
```

Open `http://localhost:3100` for the landing page and `/app` for the product.

## Deploying

1. **Web app → Vercel.** Project root `dashboard/`. Add Neon Postgres from the Vercel Marketplace
   (sets `DATABASE_URL`), then set `SESSION_SECRET` and `ADMIN_ADDRESSES`. Run `npm run db:migrate`
   once against the Neon URL.
2. **Worker → any always-on machine.** Same `DATABASE_URL`, plus the CDP keys. Start with
   `DRY_RUN=true`, watch the events, then switch to `DRY_RUN=false`.
3. Check `/api/status`: `workerOnline: true`, `agentMismatch: false`.

**Worker on a Linux server with Docker** (how the live worker runs; no Node install on the host):

```bash
git clone https://github.com/danustaif/overnight ~/overnight && cd ~/overnight
docker run --rm -v "$PWD":/app -w /app node:22-slim npm ci --ignore-scripts
docker run --rm -v "$PWD":/app node:22-slim chown -R "$(id -u):$(id -g)" /app
# .env: only CDP_*, DATABASE_URL, ANTHROPIC_API_KEY, AGENT_MODEL, DRY_RUN. chmod 600.
# Never USER_PRIVATE_KEY: the worker doesn't use it.
docker run -d --name overnight-worker --restart unless-stopped --memory 384m \
  --log-opt max-size=10m --log-opt max-file=3 --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD":/app -w /app node:22-slim node_modules/.bin/tsx src/index.ts
docker logs -f overnight-worker
```

Update: `git pull && docker restart overnight-worker`. Run **one** worker at a time: two would race
for the same agent wallet's nonce and could repay twice.

The web app's `AGENT` constant (`dashboard/lib/contracts.ts`) must be the worker's CDP account
address. `/api/status` reports a mismatch if not.

## Scripts

| Command | What it does | Moves funds? |
|---|---|---|
| `npm start` | Worker loop | Only with `DRY_RUN=false` |
| `npm run setup [-- 0xUser …]` | Creates/loads the agent wallet and writes the policy | No |
| `npm run verify-policy -- 0xUser` | 12 accept/reject cases against the live policy via CDP simulate | No |
| `npm run agent-demo -- --hf 1.04 --debt 40 --budget 25 --reserve 5` | Claude on live feed data with a hypothetical loan. Also `--threshold`, `--cap`. | No |
| `npm run smoke-web` | End-to-end web API test with a real SIWE signature (`WEB_URL` to target) | No |
| `npm run open-position` | Supplies a tokenized stock and borrows USDC from the demo wallet | Only with `-- --execute` and a typed `yes` |
| `npm run approve-guardian` | Gives (or revokes) the two grants from the demo wallet | Only with `-- --execute` and a typed `yes` |
| `npm run db:migrate` | Applies `db/schema.sql` | No |

## Tests

| Suite | Command | Covers |
|---|---|---|
| Unit (31) | `npm test` | Market calendar incl. DST and holidays, decision engine and guardrails, repay sizing, perception math, USDC flow from receipt logs |
| Policy (12) | `npm run verify-policy -- 0xUser` | The live CDP Policy accepts the 4 agent calls and rejects 8 near-misses |
| Web smoke (10) | `npm run smoke-web` | Signed-out state, 401 without session, SIWE on a non-Base chain rejected, missing Origin rejected, real SIWE works, nonce replay rejected, threshold bounds, forged cookie ignored |
| Types | `npm run typecheck`, `cd dashboard && npx tsc --noEmit` | |

### Mainnet verification

The full path ran on Base mainnet with a real position (Rabby wallet, NVDAc collateral, USDC debt):
onboarding through the UI, policy sync, a dry run under a simulated freeze, then live repays. The
live tests found a false-refund bug caused by stale balance reads on a load-balanced RPC. The
executor now reads amounts from receipt logs, and the fixed version was confirmed live: exactly 3
transactions, no refund. The agent wallet's history is public on
[BaseScan](https://basescan.org/address/0x87223ff1DB9854EF51e1f1F80226ea2F2A3B1E01).

## Demo on a weekday

Prices are live on weekdays, so the guard correctly does nothing. For a demo:

1. In `/admin`, turn on **Simulate freeze** for one wallet, and optionally raise its threshold
   above its current health factor.
2. The next tick runs the agent and repays (or logs `REPAY_DRY_RUN` in dry-run mode).
3. Every event is stored with `simulatedFreeze: true`.
4. Turn the override off afterwards.

## Monitoring and troubleshooting

| Symptom | Check |
|---|---|
| `/api/status` says worker offline | Worker process running? Same `DATABASE_URL`? Heartbeat is written every tick. |
| `agentMismatch: true` | `AGENT` in `dashboard/lib/contracts.ts` differs from the worker's CDP account |
| User status "Inactive: … approval is missing" | The user has not approved the Giver, or revoked it |
| User status "Inactive: USDC allowance to the agent is 0" | Budget is 0 or was spent |
| `CHECK_ERROR` events | Usually RPC rate limits; set `BASE_RPC_URL` |
| `REPAY_FAILED` with `MANUAL CHECK` | A receipt could not be fetched. Look up the hashes on BaseScan before doing anything; the executor did not refund on purpose. |
| Agent reasoning missing from events | `ANTHROPIC_API_KEY` unset, `AGENT_LLM=off`, or the call failed (warning in the worker log); the fixed rule ran instead |
| Worker refuses to start: spoke not registered | The configured spoke is not under the Equities Hub. Do not override; verify the addresses. |

To stop everything immediately: kill switch in `/admin`. Users can also stop it themselves at any
time by revoking the allowance (see [security.md](security.md#user-grants)).
