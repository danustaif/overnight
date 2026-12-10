# The agent

The agent decides **whether** and **how much** to repay during an oracle freeze. It is built as
an LLM that proposes and code that disposes: Claude reasons over real on-chain data, and plain,
unit-tested functions bound every number before a transaction can be signed.

```mermaid
flowchart LR
  P[Perceive<br/>perception.ts] --> R[Reason<br/>agentBrain.ts<br/>Claude]
  R --> G[Guardrails<br/>decisionEngine.ts<br/>repayAmount.ts]
  G --> X[Act<br/>repayExecutor.ts]
  X --> CDP{{CDP Policy<br/>last line}}
```

## When it runs

`decide()` in `src/decisionEngine.ts` is checked first, with no LLM involved:

| Condition | Result | Funds move? |
|---|---|---|
| No allowance or USDC balance | `noop` | No |
| Oracle live (market hours) | `noop` | No |
| HF ≥ threshold × 1.25 | `noop` | No |
| threshold ≤ HF < threshold × 1.25, frozen | `watch`: the agent writes a risk assessment, at most once an hour per wallet | No |
| HF < threshold, frozen | `repay`: the agent sizes the repay | Yes |

So Claude is only called while prices are frozen (or a demo freeze is on) and the loan is near or
below its line.

## 1. Perceive (`src/perception.ts`)

Everything is read on-chain from the sources Aave itself uses:

1. `spoke.ORACLE()` gives Aave's oracle for the Equities Hub spoke.
2. `oracle.getReserveSource(reserveId)` gives the exact Chainlink feed per collateral (AAPL, AMZN,
   GOOGL, META, MSFT, NVDA, TSLA, SPCX).
3. `spoke.getUserSuppliedAssets(reserveId, user)` tells which of those the user actually holds.
4. For each held feed, ~300 historical rounds are read in one multicall.

From that it computes:

| Field | Meaning |
|---|---|
| `dropToLiquidationPct` | Price fall that takes HF to 1.0: `(1 − 1/HF) × 100` |
| `dailyVolPct` | Realized volatility from feed rounds, sampled at most once per hour to drop tick noise |
| `gapMove2SigmaPct` | `2 × dailyVol × √(hours/24)`: a 2-sigma move over the time left until the oracle resumes |
| `hoursUntilOracleResumes` | Walks the market calendar forward in 15-minute steps |
| `feedAgeMinutes` | Minutes since Aave's price source last moved |
| `debtUsdc`, `budgetUsdc` | Debt, and `min(allowance, balance)` |

Feed history is cached for 5 minutes, since it is the same for every user.

## 2. Reason (`src/agentBrain.ts`)

- **SDK:** `@anthropic-ai/sdk`, `client.beta.messages.parse` with `betaZodOutputFormat` (structured
  output validated by a Zod schema).
- **Model:** `claude-opus-5-5` by default (`AGENT_MODEL` to override), effort `medium`,
  server-side fallbacks on, 60 s timeout, 1 retry.
- **Input:** the observation above, the per-transaction cap, and a table of options the code has
  already computed, so the model weighs trade-offs instead of doing arithmetic:

  ```json
  { "targetHealthFactor": 1.2, "repayUsdc": 5.33, "cushionPct": 16.7,
    "withinBudget": true, "transactionsNeeded": 1 }
  ```

- **Output schema:**

  | Field | Type | Use |
  |---|---|---|
  | `action` | `repay` \| `hold` | |
  | `target_health_factor` | number | What to restore to |
  | `summary` | string | One sentence shown to the loan owner |
  | `reasoning` | string | 2–4 sentences: the numbers weighed and the trade-off |

The system prompt explains the freeze, the gap risk, and that repaying spends the owner's USDC, so
the agent should restore only as much safety as the risk justifies. It is told never to invent
numbers that are not in the input.

A refusal, a missing structured output, a timeout or a missing API key all make `think()` throw;
the worker then uses the fixed rule. `AGENT_LLM=off` forces the fixed rule.

## 3. Guardrails (`src/decisionEngine.ts`, `src/repayAmount.ts`)

`sizeRepay()` turns the proposal into an amount:

| Agent proposes | Guardrail |
|---|---|
| Nothing (unavailable) | Fixed rule: repay the 2 USDC floor |
| `hold` while HF < threshold | Rejected: the 2 USDC floor runs anyway |
| `repay` to target T | T clamped to `[threshold, 3]`, amount `r = D·(1 − HF/T)`, at least the floor |

`r = D·(1 − HF/T)` follows from HF scaling inversely with USDC debt: `HF' = HF·D/(D − r)`.

Then `computeRepayAmountRaw()` takes the smallest of: that amount, the user's real debt, their
allowance, their USDC balance, and the per-transaction cap (`MAX_REPAY_PER_TX_USD`, default 10).
A larger target is reached over several ticks.

Every time a guardrail changes what the agent asked for, a `note` is stored with the event
(for example *"Capped to 10 USDC by your budget, balance, debt or the per-transaction limit"*).

## 4. Act (`src/repayExecutor.ts`)

See [security.md](security.md#the-repay-transaction-sequence). The CDP Policy is the last check:
even a bug in everything above cannot make the agent's wallet sign a call outside four shapes.

## What the user sees

Each `REPAY_*` and `AGENT_ASSESSMENT` event stores:

```json
{
  "reason": "<agent summary or rule reason>",
  "agent": { "model": "...", "action": "repay", "targetHealthFactor": 1.2, "reasoning": "..." },
  "sizing": { "amountUsd": 5.33, "targetHf": 1.2, "source": "agent", "note": "..." },
  "observation": { "healthFactor": 1.04, "collateral": [ ... ], "worstGapMove2SigmaPct": 11.25 },
  "txHashes": ["0x...", "0x...", "0x..."],
  "simulatedFreeze": false
}
```

The activity list in `/app` shows the summary and expands to the model's reasoning. `/risk`
explains the same logic in plain language.

## Example run

`npm run agent-demo -- --hf 1.04 --debt 40 --budget 25 --reserve 5` reads live NVDA feed data and
asks Claude about a hypothetical loan. Nothing is sent. Recorded result:

- **must_act** (HF 1.04, debt 40 USDC, budget 25 USDC): `repay` to target **1.2** = 5.33 USDC.
  Cushion 16.7% against an 11.25% 2-sigma gap; 1.13 judged too thin, ≥ 1.35 judged wasteful.
  The guardrails accepted it unchanged.
- **watch** (HF 1.2): `hold`, with an assessment of the same cushion vs gap.

## Deliberately not done

The agent never repays **above** the user's threshold, even when gap risk looks high. Doing so
would change what the user agreed to ("step in below X"). It reports the risk instead
(`AGENT_ASSESSMENT`), and acting earlier would have to be an explicit opt-in.
