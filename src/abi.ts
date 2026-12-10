// ABI fragments, hand-written from Aave V4 official source (github.com/aave/aave-v4, read 2026-12-10)
// and standard Chainlink aggregator interface. Human-readable ABI format (viem).

export const spokeAbi = [
  "function getUserAccountData(address user) view returns (uint256 riskPremium, uint256 avgCollateralFactor, uint256 healthFactor, uint256 totalCollateralValue, uint256 totalDebtValueRay, uint256 activeCollateralCount, uint256 borrowCount)",
  "function getReserveCount() view returns (uint256)",
  "function getReserve(uint256 reserveId) view returns (address underlying, address hub, uint16 assetId, uint8 decimals, uint24 collateralRisk, uint8 flags, uint32 dynamicConfigKey)",
  "function setUserPositionManager(address positionManager, bool approve)",
  "function supply(uint256 reserveId, uint256 amount, address onBehalfOf) returns (uint256, uint256)",
  "function borrow(uint256 reserveId, uint256 amount, address onBehalfOf) returns (uint256, uint256)",
  "function setUsingAsCollateral(uint256 reserveId, bool usingAsCollateral, address onBehalfOf)",
  "function getUserTotalDebt(uint256 reserveId, address user) view returns (uint256)",
  "function isPositionManager(address user, address positionManager) view returns (bool)",
  "function getUserSuppliedAssets(uint256 reserveId, address user) view returns (uint256)",
  "function ORACLE() view returns (address)",
] as const;

// The spoke's AaveOracle: the exact Chainlink feed Aave prices each reserve with (probed on Base 2026-12-10).
export const aaveOracleAbi = [
  "function getReserveSource(uint256 reserveId) view returns (address)",
] as const;

export const giverPositionManagerAbi = [
  "function repayOnBehalfOf(address spoke, uint256 reserveId, uint256 amount, address onBehalfOf) returns (uint256, uint256)",
] as const;

export const hubAbi = [
  "function getSpokeCount(uint256 assetId) view returns (uint256)",
  "function getSpokeAddress(uint256 assetId, uint256 index) view returns (address)",
] as const;

export const chainlinkAggregatorAbi = [
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function getRoundData(uint80 roundId) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function decimals() view returns (uint8)",
  "function description() view returns (string)",
] as const;

// ERC-20. Parameter names matter: the CDP Policy's evmData conditions refer to them by name
// (from / to / spender / value), and src/policy.ts passes this same ABI.
export const erc20Abi = [
  "function decimals() view returns (uint8)",
  "function balanceOf(address account) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function transferFrom(address from, address to, uint256 value) returns (bool)",
  "function transfer(address to, uint256 value) returns (bool)",
] as const;
