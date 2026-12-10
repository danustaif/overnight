import { createInterface } from "node:readline/promises";

/** Interactive y/n gate before any real-money action — skippable only with the literal env CONFIRM=yes. */
export async function confirmOrAbort(summary: string): Promise<void> {
  console.log("\n" + summary + "\n");
  if (process.env.CONFIRM === "yes") {
    console.log("CONFIRM=yes set — skipping interactive prompt.");
    return;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("Type EXACTLY \"yes\" to send this real transaction on Base mainnet: ");
  rl.close();
  if (answer.trim() !== "yes") {
    throw new Error("Not confirmed — aborting without sending anything.");
  }
}
