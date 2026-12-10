# On-chain integration

Everything runs on **Base mainnet** (chain id 8453). Every address below was verified live on
mainnet.

## Contracts

| Name | Address | Used for |
|---|---|---|
| Aave V4 Equities Hub | `0xa4d5947Eb727A052bae69C593FfC84247EC9864E` | Startup check that the spoke belongs to it |
| Aave V4 Spoke (MAG7, Equities Hub) | `0x17905Db0e4A3514467539956c084180616AE7B8D` | Positions, debt, position-manager approval, oracle |
| Aave V4 `GiverPositionManager` | `0x9E81c2fDE4E34CAB3AB1667ca3c932dBAED95F08` | `repayOnBehalfOf` |
| Aave oracle (spoke's `ORACLE()`) | `0xaBaf048fD7675Ea34a84332371ffd5D55E322A47` | `getReserveSource` = Chainlink feed per reserve |
| USDC (Circle, native) | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | Allowance, pull, approve, refund |
| Aerodrome AAPLc/USDC pool (v2 volatile) | `0x6b74fC52Dd84bEb8d2D1BE16732749Dee70C45e7` | Read only: positions view |
| Aerodrome NVDAc/USDC pool (v2 volatile) | `0x2e39A9018330c8784956998185D23D9dB503d1F7` | Read only: positions view |
| Aerodrome SPCXc/USDC pool (v2 volatile) | `0xe06988BF596e4F1f6aD8571D15148095597C86C1` | Read only: positions view |
| Overnight agent (CDP Server Wallet) | [`0x87223ff1DB9854EF51e1f1F80226ea2F2A3B1E01`](https://basescan.org/address/0x87223ff1DB9854EF51e1f1F80226ea2F2A3B1E01) | Spender users approve; signs repays |

The Coinbase tokenized stocks the demo scripts use (AAPLc, TSLAc, NVDAc) are listed with their
addresses in `src/config.ts` (`B20_TOKENS_BASE`).

Spoke reserves: 0 AAPL, 1 AMZN, 2 GOOGL, 3 META, 4 MSFT, 5 NVDA, 6 TSLA, **7 USDC**, 8 SPCX. The
worker does not hardcode the USDC id; it finds it with `findReserveId(spoke, USDC)` on start.

The Aerodrome pools are the only stock pools that existed on 2026-12-10, found with
`PoolFactory.getPool(stock, USDC, stable)` (`0x420DD381b31aEf6683db6B902084cB0FFECe40Da`) and the
Slipstream factory across common tick spacings. None has a gauge, so LP tokens can only sit in the
wallet. They are listed in `dashboard/lib/server/positions.ts`; Overnight only reads them.

ABIs are hand-written from Aave V4's source in `src/abi.ts`. The ERC-20 parameter names matter:
the CDP Policy refers to them by name (`from`, `to`, `spender`, `value`).

## Calls

**Reads (worker and web app)**

| Call | Purpose |
|---|---|
| `spoke.getUserAccountData(user)` | Health factor (WAD, 1e18 = 1.0) |
| `spoke.getUserTotalDebt(usdcReserve, user)` | Real debt, so the agent never pulls more than it can repay |
| `spoke.isPositionManager(user, Giver)` | Grant 1 |
| `USDC.allowance(user, agent)`, `USDC.balanceOf(user)` | Grant 2 and what can actually be pulled |
| `spoke.getUserSuppliedAssets(reserve, user)` | Which stocks the user holds |
| `spoke.ORACLE()` → `oracle.getReserveSource(reserve)` | The Chainlink feed Aave prices that stock with |
| `feed.latestRoundData()`, `feed.getRoundData(id)` | Price, freshness, ~300 rounds of history (multicall) |
| `hub.getSpokeCount / getSpokeAddress` | Startup safety check |
| `stock.balanceOf(user)`, `pool.getReserves / totalSupply / balanceOf(user)` | Positions view: stocks in the wallet and the user's share of each Aerodrome pool |
| The same reads at a past `blockNumber` | Health factor and debt right after a repay, for the repay history |

**Writes by the user (web app, their wallet)**

| Call | Purpose |
|---|---|
| `spoke.setUserPositionManager(Giver, true/false)` | Let the Giver repay for them / revoke |
| `USDC.approve(agent, budget)` | Set, change or revoke (0) the budget |

**Writes by the agent (CDP Server Wallet, through the policy)**

| Call | Purpose |
|---|---|
| `USDC.transferFrom(user, agent, amount)` | Pull just in time |
| `USDC.approve(Giver, amount)` | Let the Giver take it |
| `Giver.repayOnBehalfOf(spoke, usdcReserve, amount, user)` | Repay the user's debt |
| `USDC.transfer(user, leftover)` | Refund if a later step failed |

## When the oracle is frozen

Chainlink's tokenized-equity feeds publish from **Sunday 20:00 to Friday 20:00 New York time** and
hold the last price in between, and on NYSE holidays. Aave keeps accruing interest and can still
liquidate while the price is held.

`isOracleFreezeWindow()` in `src/marketCalendar.ts`:

- Friday from 20:00 ET, all of Saturday, Sunday until 20:00 ET (DST-aware via `Intl` with
  `America/New_York`, not a fixed offset);
- plus NYSE holidays on weekdays (`marcal`), treated as whole calendar days.

The web app uses the same rule (`dashboard/lib/freeze.ts`) for the week band and `/api/status`.

## Base Builder Code

Every transaction the project sends (agent repays, demo scripts, the user's grants in the web app)
appends the ERC-8021 data suffix for Builder Code `bc_5bej5pbj`. wagmi ignores a config-level
suffix for injected wallets, so the web app passes it on each write.
