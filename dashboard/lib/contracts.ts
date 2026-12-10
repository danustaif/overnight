import { parseAbi } from "viem";
import { Attribution } from "ox/erc8021";

// ponytail: duplicated from ../src/config.ts + ../src/abi.ts (separate Next.js package). Every
// address was live-verified on Base mainnet on 2026-12-10 (SOT 7b). Update both if they change.
export const SPOKE = "0x17905Db0e4A3514467539956c084180616AE7B8D" as const; // Aave V4 Equities Hub spoke (MAG7)
export const GIVER = "0x9E81c2fDE4E34CAB3AB1667ca3c932dBAED95F08" as const; // Aave V4 GiverPositionManager
export const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
export const USDC_DECIMALS = 6;
export const USDC_RESERVE_ID = 7n; // live-verified via findReserveId on SPOKE

// The Overnight Guardian agent (CDP Server Wallet). Public address, not a secret. Users approve
// USDC to it; the worker reports the same address in its heartbeat, and /api/status flags a mismatch.
export const AGENT = "0x87223ff1DB9854EF51e1f1F80226ea2F2A3B1E01" as const;

// Base Builder Code (ERC-8021), same as ../src/config.ts. Passed per write call: wagmi ignores a
// config-level dataSuffix for injected wallets like Rabby (wagmi#5248).
export const DATA_SUFFIX = Attribution.toDataSuffix({ codes: ["bc_5bej5pbj"] });

export const MAX_REPAY_PER_TX_USD = 10; // must match the worker's MAX_REPAY_PER_TX_USD / CDP Policy cap

export const spokeAbi = parseAbi([
  "function getUserAccountData(address user) view returns (uint256 riskPremium, uint256 avgCollateralFactor, uint256 healthFactor, uint256 totalCollateralValue, uint256 totalDebtValueRay, uint256 activeCollateralCount, uint256 borrowCount)",
  "function getUserTotalDebt(uint256 reserveId, address user) view returns (uint256)",
  "function isPositionManager(address user, address positionManager) view returns (bool)",
  "function setUserPositionManager(address positionManager, bool approve)",
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

export const THRESHOLD_MIN = 1.01; // must match the users.safety_threshold CHECK in db/schema.sql
export const THRESHOLD_MAX = 3;
export const THRESHOLD_DEFAULT = 1.08;
