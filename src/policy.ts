import { parseAbi } from "viem";
import { giverPositionManagerAbi, erc20Abi } from "./abi.js";
import { AAVE_V4_BASE, USDC_BASE } from "./config.js";

// CDP's evmData criterion wants a JSON ABI (abitype), not human-readable strings.
const giverAbiJson = parseAbi(giverPositionManagerAbi);
const erc20AbiJson = parseAbi(erc20Abi);

// CDP policy descriptions allow only alphanumerics, spaces, commas, periods (SDK regex).
export const GUARDIAN_POLICY_DESCRIPTION = "Overnight Guardian v2 non custodial";

const onlyBase = { type: "evmNetwork" as const, networks: ["base" as const], operator: "in" as const };

// Mirrors the SDK's EvmDataParameterCondition / EvmDataParameterConditionList zod shapes.
type Param =
  | { name: string; operator: "<" | "<=" | "==" | ">" | ">="; value: string }
  | { name: string; operator: "in" | "not in"; values: string[] };

/**
 * SOT Section 16.2. Four accept rules, all for sendEvmTransaction. Because rules exist for
 * that operation, every other sendEvmTransaction is rejected by default ("no_rule_matched",
 * SOT Section 7c). syncPolicy (src/cdp.ts) passes a zero-address sentinel when no user is active.
 */
export function buildGuardianPolicyRules(users: string[], agentAddress: string, capRaw: bigint) {
  const cap = capRaw.toString();
  const toUsdc = { type: "evmAddress" as const, addresses: [USDC_BASE], operator: "in" as const };

  const usdcRule = (fn: string, params: Param[]) => ({
    action: "accept" as const,
    operation: "sendEvmTransaction" as const,
    criteria: [toUsdc, onlyBase, { type: "evmData" as const, abi: erc20AbiJson, conditions: [{ function: fn, params }] }],
  });

  return [
    // R1: pull from a registered user into the agent, just in time
    usdcRule("transferFrom", [
      { name: "from", operator: "in", values: users },
      { name: "to", operator: "in", values: [agentAddress] },
      { name: "value", operator: "<=", value: cap },
    ]),
    // R2: let the Giver pull from the agent (the v1 bug: this step was missing)
    usdcRule("approve", [
      { name: "spender", operator: "in", values: [AAVE_V4_BASE.giverPositionManager] },
      { name: "value", operator: "<=", value: cap },
    ]),
    // R3: refund a registered user if a later step fails
    usdcRule("transfer", [
      { name: "to", operator: "in", values: users },
      { name: "value", operator: "<=", value: cap },
    ]),
    // R4: repay on behalf of a registered user
    {
      action: "accept" as const,
      operation: "sendEvmTransaction" as const,
      criteria: [
        { type: "evmAddress" as const, addresses: [AAVE_V4_BASE.giverPositionManager], operator: "in" as const },
        onlyBase,
        {
          type: "evmData" as const,
          abi: giverAbiJson,
          conditions: [
            {
              function: "repayOnBehalfOf",
              params: [
                { name: "onBehalfOf", operator: "in" as const, values: users },
                { name: "amount", operator: "<=" as const, value: cap },
              ],
            },
          ],
        },
      ],
    },
  ];
}
