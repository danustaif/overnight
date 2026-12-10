"use client";

import { useState } from "react";
import { formatUnits, parseUnits, type Address, type Abi } from "viem";
import { base } from "viem/chains";
import { useConnection, useReadContracts, useSignMessage, useSwitchChain, useWriteContract, useConfig } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SPOKE, GIVER, USDC, AGENT, USDC_DECIMALS, USDC_RESERVE_ID, spokeAbi, erc20Abi,
  THRESHOLD_MIN, THRESHOLD_MAX, THRESHOLD_DEFAULT,
} from "../lib/contracts";
import { postJson, errorMessage, signIn, describeEvent, type EventRow } from "../lib/client";

type UserRow = {
  enabled: boolean;
  safety_threshold: string;
  simulate_freeze: boolean;
  last_health_factor: string | null;
  last_checked_at: string | null;
  last_status: string | null;
};
type Me = { signedIn: false } | { signedIn: true; address: string; isAdmin: boolean; user: UserRow | null; events: EventRow[] };

const usdc = (raw: bigint) => Number(formatUnits(raw, USDC_DECIMALS)).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function Dashboard() {
  const { address, isConnected } = useConnection();
  if (!isConnected || !address) {
    return (
      <section className="app app-empty" id="app">
        <h2>Check your position</h2>
        <p>Connect the wallet that holds your Aave V4 Equities Hub loan on Base. Connecting only lets this page read your position.</p>
      </section>
    );
  }
  return <Connected address={address} />;
}

function healthTone(hf: number | null, threshold: number) {
  if (hf === null) return "good";
  if (hf < threshold) return "critical";
  if (hf < 1.3) return "warning";
  return "good";
}

function Connected({ address }: { address: Address }) {
  const { chainId } = useConnection();
  const wagmiConfig = useConfig();
  const queryClient = useQueryClient();
  const signMessage = useSignMessage();
  const switchChain = useSwitchChain();
  const write = useWriteContract();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "good" | "critical"; text: string } | null>(null);
  const [budget, setBudget] = useState("2");

  const reads = useReadContracts({
    contracts: [
      { address: SPOKE, abi: spokeAbi, functionName: "getUserAccountData", args: [address], chainId: base.id },
      { address: SPOKE, abi: spokeAbi, functionName: "getUserTotalDebt", args: [USDC_RESERVE_ID, address], chainId: base.id },
      { address: SPOKE, abi: spokeAbi, functionName: "isPositionManager", args: [address, GIVER], chainId: base.id },
      { address: USDC, abi: erc20Abi, functionName: "allowance", args: [address, AGENT], chainId: base.id },
      { address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [address], chainId: base.id },
    ],
    query: { refetchInterval: 15_000 },
  });
  const me = useQuery<Me>({
    queryKey: ["me", address],
    queryFn: () => fetch("/api/me").then((r) => r.json()),
    refetchInterval: 20_000,
  });

  const [account, debt, giverOk, allowance, balance] = reads.data ?? [];
  const accountData = account?.result as readonly bigint[] | undefined;
  const debtRaw = (debt?.result as bigint | undefined) ?? 0n;
  const hasDebt = debtRaw > 0n;
  const hasPosition = !!accountData && (accountData[5] > 0n || accountData[6] > 0n);
  const hf = accountData && hasDebt ? Number(accountData[2]) / 1e18 : null;
  const giverApproved = giverOk?.result === true;
  const allowanceRaw = (allowance?.result as bigint | undefined) ?? 0n;
  const balanceRaw = (balance?.result as bigint | undefined) ?? 0n;

  const session = me.data?.signedIn && me.data.address === address.toLowerCase() ? me.data : null;
  const user = session?.user ?? null;
  const threshold = user ? Number(user.safety_threshold) : THRESHOLD_DEFAULT;
  const active = !!user?.enabled && giverApproved && allowanceRaw > 0n;
  const wrongChain = chainId !== base.id;

  const refresh = () => {
    reads.refetch();
    queryClient.invalidateQueries({ queryKey: ["me", address] });
    queryClient.invalidateQueries({ queryKey: ["status"] });
  };

  async function run(label: string, action: () => Promise<void>, success?: string) {
    setBusy(label);
    setNotice(null);
    try {
      await action();
      if (success) setNotice({ tone: "good", text: success });
    } catch (err) {
      setNotice({ tone: "critical", text: errorMessage(err) });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  async function sendTx(args: { address: Address; abi: Abi; functionName: string; args: readonly unknown[] }) {
    const hash = await write.mutateAsync({ ...args, chainId: base.id } as never);
    const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: base.id });
    if (receipt.status !== "success") throw new Error("The transaction failed on-chain.");
  }

  const approveGiver = (on: boolean) =>
    sendTx({ address: SPOKE, abi: spokeAbi, functionName: "setUserPositionManager", args: [GIVER, on] });
  const setAllowance = (raw: bigint) => sendTx({ address: USDC, abi: erc20Abi, functionName: "approve", args: [AGENT, raw] });

  function budgetRaw(): bigint {
    const n = Number(budget);
    if (!Number.isFinite(n) || n <= 0) throw new Error("Enter a budget above 0 USDC.");
    return parseUnits(budget, USDC_DECIMALS);
  }

  return (
    <section className="app" id="app">
      {wrongChain && (
        <div className="banner banner-warning">
          <p>Your wallet is on another network. Overnight Guardian works on Base.</p>
          <button className="btn" disabled={switchChain.isPending} onClick={() => switchChain.mutate({ chainId: base.id })}>
            Switch to Base
          </button>
        </div>
      )}

      <div className="app-grid">
        <div className="instrument">
          <h2>Your position</h2>
          {reads.isLoading ? (
            <p className="muted">Reading your position from Base…</p>
          ) : !hasPosition ? (
            <p className="muted">
              This wallet has no Aave V4 Equities Hub position yet. Supply a tokenized stock like NVDAc and borrow USDC on
              Aave first, then come back.
            </p>
          ) : (
            <>
              <p className={`hf hf-${healthTone(hf, threshold)}`}>{hf === null ? "No debt" : hf.toFixed(2)}</p>
              <p className="hf-caption">
                {hf === null
                  ? "Nothing to protect: you have collateral but no USDC loan."
                  : hf < 1
                    ? "Below 1.00. Your position can be liquidated."
                    : `Health factor. Liquidation happens below 1.00; the guard steps in below ${threshold}.`}
              </p>
              <dl className="facts">
                <div><dt>USDC debt</dt><dd>{usdc(debtRaw)}</dd></div>
                <div><dt>USDC in wallet</dt><dd>{usdc(balanceRaw)}</dd></div>
                <div><dt>Guard budget left</dt><dd>{usdc(allowanceRaw)}</dd></div>
              </dl>
            </>
          )}
        </div>

        <div className="protection">
          <h2>Protection</h2>
          {!session ? (
            <>
              <p>
                Sign in to turn protection on. Signing proves you own this wallet. It doesn&apos;t move funds or approve
                anything.
              </p>
              <button
                className="btn btn-primary"
                disabled={!!busy}
                onClick={() => run("signin", () => signIn(address, (a) => signMessage.mutateAsync(a)))}
              >
                {busy === "signin" ? "Waiting for signature…" : "Sign in with wallet"}
              </button>
            </>
          ) : active ? (
            <ActiveControls
              user={user!}
              busy={busy}
              budget={budget}
              setBudget={setBudget}
              onPause={() =>
                run("pause", () => postJson("/api/me/settings", { enabled: false }).then(() => {}), "Protection paused. The guard won't act for you until you resume.")
              }
              onThreshold={(t) => run("threshold", () => postJson("/api/me/settings", { safetyThreshold: t }).then(() => {}), `Threshold set to ${t}.`)}
              onBudget={() => run("budget", async () => setAllowance(budgetRaw()), "Budget updated.")}
              onRevoke={() =>
                run("revoke", async () => {
                  await postJson("/api/me/settings", { enabled: false });
                  if (allowanceRaw > 0n) await setAllowance(0n);
                  if (giverApproved) await approveGiver(false);
                }, "Protection turned off and both permissions revoked.")
              }
            />
          ) : (
            <Setup
              paused={!!user && !user.enabled}
              giverApproved={giverApproved}
              allowanceRaw={allowanceRaw}
              busy={busy}
              budget={budget}
              setBudget={setBudget}
              onApproveGiver={() => run("giver", () => approveGiver(true))}
              onSetBudget={() => run("budget", async () => setAllowance(budgetRaw()))}
              onActivate={() =>
                run("activate", () => postJson("/api/me/register").then(() => {}), "Protection is on. The guard checks your position every 5 minutes.")
              }
            />
          )}
          {notice && <p className={`notice notice-${notice.tone}`} role="status">{notice.text}</p>}
        </div>
      </div>

      {session && <Activity events={session.events} />}
    </section>
  );
}

function Setup(props: {
  paused: boolean;
  giverApproved: boolean;
  allowanceRaw: bigint;
  busy: string | null;
  budget: string;
  setBudget: (v: string) => void;
  onApproveGiver: () => void;
  onSetBudget: () => void;
  onActivate: () => void;
}) {
  const budgetSet = props.allowanceRaw > 0n;
  return (
    <>
      <p>
        {props.paused
          ? "Protection is paused. Check both permissions below, then turn it back on."
          : "Three steps. Each one is a request in your wallet that you can undo at any time."}
      </p>
      <ol className="steps">
        <li className={props.giverApproved ? "done" : ""}>
          <h3>Let Aave accept repayments from the guard</h3>
          <p>Approves Aave&apos;s own Giver position manager on your position. It can only repay debt or add collateral, never withdraw or borrow.</p>
          {props.giverApproved ? (
            <p className="done-note">Approved</p>
          ) : (
            <button className="btn" disabled={!!props.busy} onClick={props.onApproveGiver}>
              {props.busy === "giver" ? "Confirm in your wallet…" : "Approve position manager"}
            </button>
          )}
        </li>
        <li className={budgetSet ? "done" : ""}>
          <h3>Set a USDC budget</h3>
          <p>The most the guard may pull from your wallet in total, and only to repay your loan. Your USDC stays in your wallet until then.</p>
          <div className="inline-form">
            <label>
              <span className="sr-only">Budget in USDC</span>
              <input type="number" min="0" step="0.5" inputMode="decimal" value={props.budget} onChange={(e) => props.setBudget(e.target.value)} />
            </label>
            <span className="unit">USDC</span>
            <button className="btn" disabled={!!props.busy} onClick={props.onSetBudget}>
              {props.busy === "budget" ? "Confirm in your wallet…" : budgetSet ? "Change budget" : "Set budget"}
            </button>
          </div>
          {budgetSet && <p className="done-note">Budget set: {usdc(props.allowanceRaw)} USDC</p>}
        </li>
        <li>
          <h3>Turn on protection</h3>
          <p>The guard starts checking your health factor every 5 minutes.</p>
          <button
            className="btn btn-primary"
            disabled={!!props.busy || !props.giverApproved || !budgetSet}
            onClick={props.onActivate}
          >
            {props.busy === "activate" ? "Turning on…" : props.paused ? "Resume protection" : "Turn on protection"}
          </button>
        </li>
      </ol>
    </>
  );
}

function ActiveControls(props: {
  user: UserRow;
  busy: string | null;
  budget: string;
  setBudget: (v: string) => void;
  onPause: () => void;
  onThreshold: (t: number) => void;
  onBudget: () => void;
  onRevoke: () => void;
}) {
  const [threshold, setThreshold] = useState(props.user.safety_threshold);
  const t = Number(threshold);
  const validThreshold = Number.isFinite(t) && t >= THRESHOLD_MIN && t <= THRESHOLD_MAX;
  return (
    <>
      <p className="on-state">
        <span className="dot" aria-hidden /> Protection is on
        {props.user.simulate_freeze && <span className="demo-tag">Demo: freeze simulated</span>}
      </p>
      <p className="muted">
        {props.user.last_checked_at
          ? `Last check ${new Date(props.user.last_checked_at).toLocaleString()}: ${props.user.last_status}`
          : "Waiting for the first check. This takes up to 5 minutes."}
      </p>

      <div className="control">
        <label htmlFor="threshold">Step in when health factor is below</label>
        <div className="inline-form">
          <input id="threshold" type="number" min={THRESHOLD_MIN} max={THRESHOLD_MAX} step="0.01" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          <button className="btn" disabled={!!props.busy || !validThreshold || t === Number(props.user.safety_threshold)} onClick={() => props.onThreshold(t)}>
            Save threshold
          </button>
        </div>
        {!validThreshold && <p className="form-error">Use a value from {THRESHOLD_MIN} to {THRESHOLD_MAX}.</p>}
      </div>

      <div className="control">
        <label htmlFor="budget">Budget</label>
        <div className="inline-form">
          <input id="budget" type="number" min="0" step="0.5" inputMode="decimal" value={props.budget} onChange={(e) => props.setBudget(e.target.value)} />
          <span className="unit">USDC</span>
          <button className="btn" disabled={!!props.busy} onClick={props.onBudget}>
            {props.busy === "budget" ? "Confirm in your wallet…" : "Change budget"}
          </button>
        </div>
      </div>

      <div className="control-row">
        <button className="btn btn-quiet" disabled={!!props.busy} onClick={props.onPause}>
          {props.busy === "pause" ? "Pausing…" : "Pause protection"}
        </button>
        <button className="btn btn-danger" disabled={!!props.busy} onClick={props.onRevoke}>
          {props.busy === "revoke" ? "Confirm in your wallet…" : "Turn off and revoke"}
        </button>
      </div>
    </>
  );
}

function Activity({ events }: { events: EventRow[] }) {
  return (
    <div className="activity">
      <h2>Activity</h2>
      {events.length === 0 ? (
        <p className="muted">Nothing yet. Everything the guard does for this wallet shows up here.</p>
      ) : (
        <ul>
          {events.map((e) => {
            const txs = (e.payload.txHashes as string[] | undefined) ?? [];
            return (
              <li key={e.id}>
                <time dateTime={e.created_at}>{new Date(e.created_at).toLocaleString()}</time>
                <p>
                  {describeEvent(e)}
                  {txs.map((h, i) => (
                    <a key={h} href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer" className="tx">
                      tx {i + 1}
                    </a>
                  ))}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
