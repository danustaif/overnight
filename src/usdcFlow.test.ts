import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeAbiParameters, encodeEventTopics, parseAbi, type Log } from "viem";
import { usdcMoved } from "./usdcFlow.js";
import { USDC_BASE } from "./config.js";

const abi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
const USER = "0x98fa0e1e339bca65e3588b738725d32fffc0fc1f";
const AGENT = "0x87223ff1db9854ef51e1f1f80226ea2f2a3b1e01";
const GIVER = "0x9e81c2fde4e34cab3ab1667ca3c932dbaed95f08";
const HUB = "0xa4d5947eb727a052bae69c593ffc84247ec9864e";

const transfer = (from: string, to: string, value: bigint, token: string = USDC_BASE) =>
  ({
    address: token,
    topics: encodeEventTopics({ abi, eventName: "Transfer", args: { from: from as `0x${string}`, to: to as `0x${string}` } }),
    data: encodeAbiParameters([{ type: "uint256" }], [value]),
  }) as unknown as Log;

test("measures exactly what the agent paid the Giver in the mainnet repay (tx3)", () => {
  const repayLogs = [transfer(AGENT, GIVER, 250_000n), transfer(GIVER, HUB, 250_000n)];
  assert.equal(usdcMoved(repayLogs, AGENT, GIVER), 250_000n);
  assert.equal(usdcMoved(repayLogs, GIVER, HUB), 250_000n);
});

test("pulled minus paid is zero for a full repay, so no refund", () => {
  const pulled = usdcMoved([transfer(USER, AGENT, 250_000n)], USER, AGENT);
  const paid = usdcMoved([transfer(AGENT, GIVER, 250_000n)], AGENT, GIVER);
  assert.equal(pulled - paid, 0n);
});

test("refunds the difference when the Giver only takes part (debt shrank)", () => {
  const pulled = usdcMoved([transfer(USER, AGENT, 250_000n)], USER, AGENT);
  const paid = usdcMoved([transfer(AGENT, GIVER, 150_000n)], AGENT, GIVER);
  assert.equal(pulled - paid, 100_000n);
});

test("ignores transfers of other tokens and other parties", () => {
  const logs = [transfer(AGENT, GIVER, 1n, "0x0000000000000000000000000000000000000001"), transfer(USER, GIVER, 5n)];
  assert.equal(usdcMoved(logs, AGENT, GIVER), 0n);
});
