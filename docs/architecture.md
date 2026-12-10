# Architecture

Overnight has three moving parts: a web app people use, a worker that acts, and a
Postgres database they share. Nothing holds user funds between actions.

```mermaid
flowchart LR
  subgraph Browser
    U[User wallet<br/>Base Account / Rabby / MetaMask]
    W[Web app<br/>dashboard/]
  end
  subgraph Vercel
    API[Next.js API routes<br/>SIWE, sessions, settings]
  end
  DB[(Postgres<br/>users · events · control)]
  subgraph "Operator machine"
    WK[Worker<br/>src/index.ts]
    AI[Claude<br/>Anthropic API]
    CDP[CDP Server Wallet<br/>+ Policy Engine]
  end
  subgraph "Base mainnet"
    AAVE[Aave V4 Equities Hub<br/>Spoke + GiverPositionManager]
    USDC[USDC]
    CL[Chainlink equity feeds]
  end

  U -- "approve Giver, approve USDC budget" --> AAVE & USDC
  W --> API --> DB
  WK --> DB
  WK -- "read HF, debt, allowance, feeds" --> AAVE & USDC & CL
  WK -- "observation" --> AI
  WK -- "sign tx" --> CDP -- "transferFrom / approve / repayOnBehalfOf / transfer" --> USDC & AAVE
```

## Components

### Web app (`dashboard/`)

Next.js 16 (App Router), deployed to Vercel. Two route groups, each with its own root layout:

| Route group | Paths | What it is |
|---|---|---|
| `app/(landing)` | `/` | Marketing page. Static markup plus a GSAP/Lenis motion runtime and Hairline line-art figures. |
| `app/(app)` | `/app`, `/risk`, `/admin`, `/blocked` | The product: position view, 4-step setup, settings, activity log, operator console. |
| `app/api` | `/api/*` | Auth (SIWE), the user's record, settings, public status, admin actions. |

Client stack: **wagmi 3 + viem** for wallet and chain reads, **TanStack Query** as the data layer.
Wallets: **Base Account** ("Sign in with Base": connect and Sign-In With Ethereum in one popup)
first, then any EIP-6963 browser wallet. The wagmi state is kept in a cookie, so the server renders
the connected wallet on refresh instead of flashing "Connect wallet".

The web app never signs anything on the user's behalf and never holds CDP keys. It records who
signed up and their settings; everything that touches money happens in the user's own wallet
(grants) or in the worker (repays).

### Worker (`src/`)

A long-running Node process on the operator's machine. It holds the only secrets that can move
funds (CDP API key and wallet secret), which is why it is not on Vercel.

Every `POLL_INTERVAL_SECONDS` (default 300) it runs one **tick**:

```mermaid
sequenceDiagram
  participant T as tick()
  participant DB as Postgres
  participant CDP as CDP Policy
  participant C as Base (reads)
  participant A as Agent (Claude)
  T->>DB: kill switch? write heartbeat
  T->>DB: list enabled users
  alt user list changed
    T->>CDP: syncPolicy(users)
  end
  loop each user, one at a time
    T->>C: health factor, debt, allowance, balance, Giver approval
    T->>T: decide(): noop / watch / repay
    opt watch or repay
      T->>C: perceive: oracle feeds, volatility, time to reopen
      T->>A: think(mode, observation)
      A-->>T: plan {action, target HF, summary, reasoning}
    end
    opt repay
      T->>T: sizeRepay() + computeRepayAmountRaw()  (guardrails)
      T->>CDP: pull → approve → repay (→ refund leftover)
    end
    T->>DB: record check + log event
  end
```

Users are processed **sequentially**: every transaction comes from the same agent account, and
parallel users would race on its nonce.

On start the worker refuses to run unless the configured Spoke is registered under the Aave V4
Equities Hub (`verifySpokeBelongsToHub`), and it resolves the USDC reserve id on-chain instead of
trusting a constant.

| File | Role |
|---|---|
| `index.ts` | Main loop, per-user check, event logging |
| `marketCalendar.ts` | Is the equity oracle frozen right now? (Fri 20:00 → Sun 20:00 ET, NYSE holidays) |
| `chainReader.ts` | Position, funding state, spoke/hub verification |
| `perception.ts` | What the agent sees: collateral feeds, volatility, gap risk, hours to reopen |
| `agentBrain.ts` | Claude call with structured output |
| `decisionEngine.ts` | Guardrails: when to act, how much is allowed |
| `repayAmount.ts` | Final amount = min of every limit |
| `repayExecutor.ts` | The 3-transaction repay with refund on failure |
| `usdcFlow.ts` | Reads USDC moved from receipt logs (not balance reads) |
| `cdp.ts`, `policy.ts` | Agent wallet and its on-chain-enforced policy |
| `db.ts` | Users, events, heartbeat |

### Database (`db/schema.sql`)

Three tables shared by the web app and the worker. See [data-and-api.md](data-and-api.md).

## Data flow for one protective repay

1. **User, once, from their own wallet:**
   `spoke.setUserPositionManager(Giver, true)` and `USDC.approve(agent, budget)`.
   The web app verifies both on-chain before it lets the user register.
2. **Worker, every tick:** the oracle is frozen and the user's health factor is below their
   threshold.
3. **Agent:** reads the market, proposes a target health factor.
4. **Guardrails:** turn that into a USDC amount within every limit.
5. **Executor (3 transactions, signed through the CDP Policy):**
   `USDC.transferFrom(user → agent)` → `USDC.approve(Giver)` →
   `Giver.repayOnBehalfOf(spoke, usdcReserve, amount, user)`.
   If step 2 or 3 fails, the pulled USDC goes straight back with `USDC.transfer(user)`.
6. **Log:** the event, with the agent's reasoning, the guardrail notes and the transaction
   hashes, appears in the user's activity list.

## Why this shape

- **Worker off Vercel.** Serverless functions are short-lived and would need the CDP keys in a
  shared environment. A single long-running process keeps keys on one machine and gives a simple
  nonce story.
- **Allowance instead of deposits.** The user's USDC stays in their wallet until the moment it is
  used. Their allowance is their budget, and revoking it stops everything without our help.
- **Postgres as the only link between web and worker.** The web app writes intent (who is signed
  up, thresholds, kill switch); the worker writes results (heartbeat, checks, events). No queue, no
  RPC between them.
- **Two route groups.** The landing page and the app have different fonts, scripts and providers;
  separate root layouts keep the app free of the landing's motion libraries.
