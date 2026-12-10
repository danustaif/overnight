# Security model

The design goal: **the operator cannot take a user's funds, even if the worker is compromised.**
Four independent layers enforce that, from the user's own wallet down to Coinbase's signing
service.

| Layer | Enforced by | What it guarantees |
|---|---|---|
| USDC allowance | USDC contract | Total budget. Funds stay in the user's wallet until a repay. Set to 0 to stop everything. |
| Position manager | Aave V4 Spoke | Only Aave's governance-approved `GiverPositionManager` may act, and only to repay or supply. It cannot withdraw collateral or borrow. |
| CDP Policy | Coinbase signing service | The agent wallet can sign four call shapes only, each ≤ 10 USDC, only for signed-up users. |
| Worker code | `src/` | Amount = min(chunk, debt, allowance, balance, cap); leftover is refunded; unknown outcomes are never auto-refunded. |

## User grants

Done once, from the user's own wallet, in the `/app` setup:

| Step | Call | Checked with |
|---|---|---|
| 1 | Sign-In With Ethereum (proves wallet ownership) | `/api/auth/verify` |
| 2 | `spoke.setUserPositionManager(Giver, true)` | `spoke.isPositionManager(user, Giver)` |
| 3 | `USDC.approve(agent, budget)` | `USDC.allowance(user, agent)` |
| 4 | Pick a threshold, turn on | `/api/me/register` re-checks 2 and 3 on-chain before accepting |

**Revoking needs no help from us.** From any wallet or block explorer:
`USDC.approve(agent, 0)` and `spoke.setUserPositionManager(Giver, false)`. The `/risk` page lists
the exact addresses. Pausing in the app also removes the user from the CDP Policy on the next tick.

## The agent wallet and its policy

The agent signs with a **Coinbase Developer Platform (CDP) Server Wallet**. Its keys live in
Coinbase's infrastructure; the worker holds only API credentials. An account-level policy
(`src/policy.ts`) is evaluated by Coinbase **before** signing:

| Rule | Contract | Function and constraints |
|---|---|---|
| R1 pull | USDC | `transferFrom`: `from` ∈ signed-up users, `to` = agent, `value` ≤ cap |
| R2 approve | USDC | `approve`: `spender` = Giver, `value` ≤ cap |
| R3 refund | USDC | `transfer`: `to` ∈ signed-up users, `value` ≤ cap |
| R4 repay | Giver | `repayOnBehalfOf`: `onBehalfOf` ∈ signed-up users, `amount` ≤ cap |

All four rules are `sendEvmTransaction` on network `base` only. Because rules exist for that
operation, **any other transaction is rejected by default**. The worker re-syncs the user list
into the policy whenever it changes. With no active users it writes the zero address, which
matches nobody and revokes everyone at once.

`npm run verify-policy -- 0xUser` checks 12 cases against the live policy with CDP's simulate
endpoint (no gas): the 4 legitimate calls are accepted and 8 near-misses are rejected (stranger as
`from`/`to`/`onBehalfOf`, over-cap amounts, approve to another spender, repay sent to the wrong
contract).

**What an attacker with the worker's CDP credentials could do:** pull up to the cap per transaction
from a signed-up user **into the agent wallet**, within that user's allowance. They could not send
it anywhere except back to a signed-up user or into that user's Aave debt. The user's allowance
bounds the total.

## The repay transaction sequence

`executeProtectiveRepay()` in `src/repayExecutor.ts`:

```mermaid
flowchart TD
  A[transferFrom user → agent] -->|success| B[approve Giver]
  A -->|failed| Z1[stop: nothing moved]
  A -->|unknown| M1[MANUAL CHECK]
  B -->|success| C[repayOnBehalfOf user]
  B -->|failed| R[transfer leftover → user]
  C -->|success| D{leftover?}
  C -->|reverted| R
  C -->|unknown| M2[MANUAL CHECK<br/>no auto-refund]
  D -->|yes| R
  D -->|no| OK[repaid]
  R --> RF[refunded]
```

- **Amounts come from receipt logs, not balance reads.** `usdcMoved()` sums the USDC `Transfer`
  events in each receipt. A load-balanced public RPC can answer a balance read from a node that has
  not seen the latest block; on mainnet that once made a successful repay look unspent and caused
  a false refund. Receipt logs cannot be stale.
- **Unknown outcome = no automatic refund.** If a receipt cannot be fetched, the transaction may
  have landed. Refunding would then pay the user twice from the agent's own funds, so the executor
  stops and logs `MANUAL CHECK`.
- **Every write carries a Base Builder Code** (ERC-8021 data suffix). Contracts ignore trailing
  calldata; it only attributes the transaction.
- **`DRY_RUN` is on unless the value is exactly `false`.** Anything else only logs decisions.

## Web app

| Concern | Measure | Where |
|---|---|---|
| Wallet ownership | Sign-In With Ethereum via `viem/siwe`, chain must be Base, domain must match host. Smart wallets are verified with ERC-1271 / ERC-6492. | `app/api/auth/verify` |
| Replay | Nonce in a signed, httpOnly, 10-minute cookie; deleted after one use | `app/api/auth/nonce`, `verify` |
| Sessions | Stateless `base64url(json).HMAC-SHA256`, 24 h expiry inside the signed body, constant-time compare, `httpOnly`, `SameSite=Lax`, `Secure` in production | `lib/server/session.ts` |
| CSRF | Every state-changing route requires an `Origin` that matches the host | `lib/server/http.ts` |
| Spam registrations | Registration requires both on-chain grants first, so each costs the spammer gas | `app/api/me/register` |
| Admin | Allowlist from `ADMIN_ADDRESSES`; same session + Origin checks | `requireAdmin` |
| Input | Threshold checked against `[1.01, 3]` in the API and by a database `CHECK` | `app/api/me/settings`, `db/schema.sql` |
| Eligibility | US visitors get `451` on the API and a redirect to `/blocked`, via Vercel's `x-vercel-ip-country` | `proxy.ts` |
| Secrets | No CDP keys on Vercel. The web app only needs `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_ADDRESSES`. | `.env.example` |

`smoke-web` exercises these with a real SIWE signature (see [operations.md](operations.md#tests)).

## Operator controls

- **Kill switch** (`/admin`): the worker writes its heartbeat and skips all users while it is on.
- **Simulate freeze** for one wallet (`/admin`): lets a demo run on a weekday. Every repay it causes
  is stored with `simulatedFreeze: true`, so a simulated action can never pass for a real one.
- **Heartbeat** (`/api/status`): shows whether the worker is online, dry-run or live, and flags it if
  the worker's agent address differs from the one users approve in the web app.

## Known limits

- The policy constrains `sendEvmTransaction`. Other CDP signing operations are not used by the
  worker but are not explicitly denied.
- Gas for the agent's transactions is paid by the operator.
- The worker reacts within one poll interval (5 minutes), and only while it runs.
- A large enough reopening gap can still liquidate a position; the guard reduces debt beforehand,
  it does not guarantee survival. `/risk` says this to users.
