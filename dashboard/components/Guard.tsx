"use client";

import { useState } from "react";
import { formatUnits, parseUnits, type Address, type Abi } from "viem";
import { base } from "viem/chains";
import { useConnection, useReadContracts, useSignMessage, useSwitchChain, useWriteContract, useConfig } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SPOKE, GIVER, USDC, AGENT, USDC_DECIMALS, USDC_RESERVE_ID, spokeAbi, erc20Abi, DATA_SUFFIX,
  THRESHOLD_MIN, THRESHOLD_MAX, THRESHOLD_DEFAULT,
} from "../lib/contracts";
import { postJson, errorMessage, signIn, describeEvent, agentWhy, type EventRow } from "../lib/client";
import { etClock, hourOfWeek, inWeekendFreeze, FREEZE_START_HOUR, FREEZE_END_HOUR, WEEK_HOURS } from "../lib/freeze";
import { useServiceStatus } from "./StatusPill";
import { ConnectButton } from "./ConnectButton";
import { VaultArt } from "./VaultArt";
import { Positions } from "./Positions";
import { RepayHistory } from "./RepayHistory";

type UserRow = {
  enabled: boolean;
  safety_threshold: string;
  simulate_freeze: boolean;
  last_health_factor: string | null;
  last_checked_at: string | null;
  last_status: string | null;
};
type Me = { signedIn: false } | { signedIn: true; address: string; isAdmin: boolean; user: UserRow | null; events: EventRow[]; repays?: EventRow[] };
type Notice = { tone: "good" | "critical"; text: string } | null;

const REPAY_CHUNK = 2_000_000n; // the worker pulls 2 USDC per repay
const usdc = (raw: bigint) => Number(formatUnits(raw, USDC_DECIMALS)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const scan = (a: string) => `https://basescan.org/address/${a}`;
/** Price drop that takes a single-collateral position from this health factor to 1.00. */
const dropToLiquidation = (hf: number) => Math.max(0, (1 - 1 / hf) * 100);
const round2 = (n: number) => Math.round(n * 100) / 100;

function ago(iso: string | null) {
  if (!iso) return null;
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : new Date(iso).toLocaleDateString();
}
function span(hours: number) {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${m}m`;
}
/** "Frozen, wakes in 16h 50m" or "Live, freezes in 2d 4h", from the weekly schedule in lib/freeze. */
function feedLine(frozen: boolean | undefined) {
  const c = etClock();
  const now = hourOfWeek(c);
  if (inWeekendFreeze(c)) return { frozen: true, text: `Frozen, wakes in ${span((FREEZE_END_HOUR - now + WEEK_HOURS) % WEEK_HOURS)}` };
  if (frozen) return { frozen: true, text: "Frozen (market holiday)" };
  return { frozen: false, text: `Live, freezes in ${span((FREEZE_START_HOUR - now + WEEK_HOURS) % WEEK_HOURS)}` };
}

const Info = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <circle cx="8" cy="8" r="6.5" /><path d="M8 7v4M8 5v.01" />
  </svg>
);
const Check = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="var(--ac)" strokeWidth="2" aria-hidden="true"><path d="M3 8.5l3 3 7-7" /></svg>
);
const Cross = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="var(--mu)" strokeWidth="2" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
);

export function Guard() {
  // After a refresh wagmi restores the address from its cookie and sits in "reconnecting" until the
  // wallet answers; treat that as connected so the page never blinks back to the connect screen.
  const { address, isConnected, isReconnecting } = useConnection();
  if (!address || !(isConnected || isReconnecting)) {
    return (
      <section className="g-stage" aria-label="Guard">
        <VaultArt state="off" coins={0} />
        <div className="g-col">
          <h1 className="g-word muted-word">OFF</h1>
          <p className="g-say">Connect the wallet that holds your Aave V4 loan on Base. Then turn the guard on in four short steps.</p>
          <div className="g-row">
            <ConnectButton />
            <span className="g-k">Reading your loan needs no signature.</span>
          </div>
        </div>
      </section>
    );
  }
  return <Connected address={address} />;
}

function Connected({ address }: { address: Address }) {
  const { chainId } = useConnection();
  const wagmiConfig = useConfig();
  const queryClient = useQueryClient();
  const signMessage = useSignMessage();
  const switchChain = useSwitchChain();
  const write = useWriteContract();
  const status = useServiceStatus();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [budget, setBudget] = useState("10");
  const [viewStep, setViewStep] = useState<number | null>(null);
  const [thr, setThr] = useState<number | null>(null);
  const [customThr, setCustomThr] = useState(false);
  const [thrText, setThrText] = useState("1.12");
  const [panel, setPanel] = useState<"adjust" | "activity" | null>(null);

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
  const savedThr = user ? Number(user.safety_threshold) : THRESHOLD_DEFAULT;
  const threshold = thr ?? savedThr;
  const active = !!user?.enabled && giverApproved && allowanceRaw > 0n;
  const wrongChain = chainId !== base.id;
  const repaysLeft = Number(allowanceRaw / REPAY_CHUNK);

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
      setViewStep(null);
    } catch (err) {
      setNotice({ tone: "critical", text: errorMessage(err) });
    } finally {
      setBusy(null);
      refresh();
    }
  }
  async function sendTx(args: { address: Address; abi: Abi; functionName: string; args: readonly unknown[] }) {
    const hash = await write.mutateAsync({ ...args, chainId: base.id, dataSuffix: DATA_SUFFIX } as never);
    const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: base.id });
    if (receipt.status !== "success") throw new Error("The transaction failed on-chain.");
  }
  const approveGiver = (on: boolean) => sendTx({ address: SPOKE, abi: spokeAbi, functionName: "setUserPositionManager", args: [GIVER, on] });
  const setAllowance = (raw: bigint) => sendTx({ address: USDC, abi: erc20Abi, functionName: "approve", args: [AGENT, raw] });
  function budgetRaw(): bigint {
    const n = Number(budget);
    if (!Number.isFinite(n) || n <= 0) throw new Error("Enter a budget above 0 USDC.");
    return parseUnits(budget, USDC_DECIMALS);
  }
  const stepThr = (d: number) => setThr(round2(Math.min(THRESHOLD_MAX, Math.max(THRESHOLD_MIN, threshold + d))));

  const banner = wrongChain && (
    <div className="g-banner" role="status">
      <p>Your wallet is on another network. Overnight works on Base.</p>
      <button type="button" className="btn btn-quiet" disabled={switchChain.isPending} onClick={() => switchChain.mutate({ chainId: base.id })}>
        Switch to Base
      </button>
    </div>
  );
  const noticeEl = notice && <p className={`g-notice ${notice.tone}`} role="status">{notice.text}</p>;
  const drop = hf !== null && hf > 1 ? dropToLiquidation(hf) : null;
  // Below every screen: where this wallet's stocks are, and every repay the guard has made.
  const more = (
    <>
      <Positions address={address} hf={hf} guarded={active} dropPct={drop} />
      {session && <RepayHistory repays={session.repays ?? []} />}
    </>
  );

  // ---------- Reading / no loan ----------
  if (reads.isLoading || !hasPosition) {
    return (
      <>
        {banner}
        <section className="g-stage" aria-label="Guard">
          <VaultArt state="off" coins={0} />
          <div className="g-col">
            {reads.isLoading ? (
              <>
                <h1 className="g-word muted-word">…</h1>
                <p className="g-say">Reading your Aave V4 position from Base.</p>
              </>
            ) : (
              <>
                <h1 className="g-word muted-word">NO LOAN</h1>
                <p className="g-say">
                  This wallet has no Aave V4 Equities Hub position yet. Supply a tokenized stock like NVDAc and borrow USDC on Aave first, then come back.
                </p>
                <a className="btn" href="https://app.aave.com" target="_blank" rel="noreferrer">Open Aave</a>
              </>
            )}
          </div>
        </section>
        {more}
      </>
    );
  }

  // ---------- Guarded ----------
  if (active) {
    const feed = feedLine(status.data?.oracleFrozen);
    const lastRepay = session?.events.find((e) => e.type === "REPAY_REPAID");
    const lastTx = (lastRepay?.payload.txHashes as string[] | undefined)?.[0];
    const below = hf !== null && hf < savedThr;
    // The worker only acts while the price feed is frozen (or a demo freeze is on); never imply otherwise.
    const actsNow = feed.frozen || !!user?.simulate_freeze;
    const service = status.data?.killed
      ? { text: "Paused by operator", tone: "critical" }
      : status.data && !status.data.workerOnline
        ? { text: "Offline", tone: "critical" }
        : status.data?.dryRun
          ? { text: "On watch (dry run)", tone: "" }
          : { text: `On watch${user?.last_checked_at ? `, checked ${ago(user.last_checked_at)}` : ""}`, tone: "" };
    return (
      <>
        {banner}
        <section className="g-stage" aria-label="Guard">
          <VaultArt state="on" coins={Math.min(5, repaysLeft)} />
          <div className="g-col">
            <h1 className="g-word">GUARDED</h1>
            <p className="g-say">
              {hf === null ? (
                <>You have no USDC debt right now, so there is nothing to repay. The guard keeps watching.</>
              ) : below && actsNow ? (
                <>Your health factor is <b className="crit">{hf.toFixed(3)}</b>, below your line of {savedThr.toFixed(2)}. Prices are frozen, so the guard repays up to 2 USDC on its next check.</>
              ) : below ? (
                <>Your health factor is <b className="crit">{hf.toFixed(3)}</b>, below your line of {savedThr.toFixed(2)}. Prices are live, so the guard won&apos;t step in until they freeze. Repay on Aave yourself if you&apos;re worried.</>
              ) : (
                <>About <b>{drop!.toFixed(1)}%</b> price drop to liquidation. If your health factor falls below {savedThr.toFixed(2)} while prices are frozen, the guard repays 2 USDC.</>
              )}
            </p>
            {user?.simulate_freeze && <span className="g-tag">Demo: freeze simulated by the operator</span>}
            <div className="g-seg" role="group" aria-label="Guard">
              <button
                type="button"
                aria-pressed="false"
                disabled={!!busy}
                onClick={() => run("pause", () => postJson("/api/me/settings", { enabled: false }).then(() => {}), "Guard paused. It won't act until you turn it back on.")}
              >
                {busy === "pause" ? "Pausing…" : "Off"}
              </button>
              <button type="button" className="sel" aria-pressed="true">Guard</button>
            </div>
            <dl className="g-rows">
              <div><dt>Health factor</dt><dd className={below ? "crit" : "frost"}>{hf === null ? "No debt" : hf.toFixed(3)}</dd></div>
              <div><dt>Price feed</dt><dd className={feed.frozen ? "frost" : ""}>{feed.text}</dd></div>
              <div>
                <dt>Budget left</dt>
                <dd>
                  <span className="g-bar" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <i key={i} className={i < Math.min(5, repaysLeft) ? "" : "e"} />)}</span>
                  {usdc(allowanceRaw)} USDC
                </dd>
              </div>
              <div>
                <dt>Last repay</dt>
                <dd>
                  {lastRepay ? (
                    <>
                      {new Date(lastRepay.created_at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })} · {String(lastRepay.payload.amountUsdc)} USDC
                      {lastTx && <a href={`https://basescan.org/tx/${lastTx}`} target="_blank" rel="noreferrer">tx</a>}
                    </>
                  ) : "None yet"}
                </dd>
              </div>
              <div><dt>Guard service</dt><dd className={service.tone === "critical" ? "crit" : ""}>{service.text}</dd></div>
            </dl>
            {user?.last_status && (
              <div className="g-agent" aria-live="polite">
                <span className="g-lbl">Agent{user.last_checked_at ? `, ${ago(user.last_checked_at)}` : ""}</span>
                <p>{user.last_status}</p>
              </div>
            )}
            <div className="g-links">
              <button type="button" className="g-qt" aria-expanded={panel === "adjust"} onClick={() => setPanel(panel === "adjust" ? null : "adjust")}>Adjust</button>
              <button type="button" className="g-qt" aria-expanded={panel === "activity"} onClick={() => setPanel(panel === "activity" ? null : "activity")}>Activity</button>
            </div>
            {noticeEl}
            {panel === "adjust" && (
              <div className="g-panel">
                <div className="g-field">
                  <span className="g-lbl" id="thr-l">Step in below</span>
                  <div className="g-row">
                    <span className="g-stepper" role="group" aria-labelledby="thr-l">
                      <button type="button" aria-label="Lower" onClick={() => stepThr(-0.01)}>−</button>
                      <output>{threshold.toFixed(2)}</output>
                      <button type="button" aria-label="Raise" onClick={() => stepThr(0.01)}>+</button>
                    </span>
                    <button
                      type="button"
                      className="btn"
                      disabled={!!busy || threshold === savedThr}
                      onClick={() => run("threshold", () => postJson("/api/me/settings", { safetyThreshold: threshold }).then(() => {}), `The guard now steps in below ${threshold.toFixed(2)}.`)}
                    >
                      Save
                    </button>
                  </div>
                </div>
                <div className="g-field">
                  <label className="g-lbl" htmlFor="bud-adj">Budget</label>
                  <div className="g-row">
                    <span className="g-inp"><input id="bud-adj" type="number" min="0" step="1" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} /><span>USDC</span></span>
                    <button type="button" className="btn" disabled={!!busy} onClick={() => run("budget", async () => setAllowance(budgetRaw()), "Budget updated.")}>
                      {busy === "budget" ? "Confirm in your wallet…" : "Change"}
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  className="g-qt danger"
                  disabled={!!busy}
                  onClick={() =>
                    run("revoke", async () => {
                      await postJson("/api/me/settings", { enabled: false });
                      if (allowanceRaw > 0n) await setAllowance(0n);
                      if (giverApproved) await approveGiver(false);
                    }, "Guard turned off and both approvals revoked.")
                  }
                >
                  {busy === "revoke" ? "Confirm in your wallet…" : "Turn off and revoke both approvals"}
                </button>
              </div>
            )}
            {panel === "activity" && (
              <div className="g-panel">
                {session?.events.length ? (
                  <ul className="g-events">
                    {session.events.map((e) => {
                      const txs = (e.payload.txHashes as string[] | undefined) ?? [];
                      const why = agentWhy(e);
                      return (
                        <li key={e.id}>
                          <time dateTime={e.created_at}>{new Date(e.created_at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}</time>
                          <span>
                            {describeEvent(e)}
                            {txs.map((h, i) => <a key={h} href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer"> tx {i + 1}</a>)}
                            {why && (
                              <details className="g-why">
                                <summary>Agent reasoning · {why.model}</summary>
                                <p>{why.reasoning}</p>
                                {why.note && <p className="g-k">Guardrail: {why.note}</p>}
                              </details>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="g-k">Nothing yet. Every check and repay for this wallet shows up here.</p>
                )}
              </div>
            )}
          </div>
        </section>
        {more}
      </>
    );
  }

  // ---------- Setup (design canvas: S2 Safe card, step 3 = 3A amount box, step 4 = 4B risk bar + presets) ----------
  const paused = !!user && !user.enabled;
  const done = [!!session, giverApproved, allowanceRaw > 0n, false];
  const current = done.findIndex((d) => !d) + 1;
  const step = viewStep && viewStep <= current ? viewStep : current;
  const names = ["Sign in", "Allow Aave", "Budget", paused ? "Resume" : "Turn on"];
  const n = Number(budget);
  const repays = Number.isFinite(n) && n > 0 ? Math.floor(n / 2) : 0;
  // Price drop (in %) that takes this loan's health factor down to `line`. Health factor moves with the collateral price.
  const dropTo = (line: number) => (hf === null ? null : (1 - line / hf) * 100);
  const stepsInText = (line: number) => {
    const d = dropTo(line);
    if (d === null) return "Watches your loan once you borrow.";
    return d > 0 ? `Steps in after a ${d.toFixed(1)}% price drop.` : "Repays right away: your loan is already below this line.";
  };
  const PRESETS = [
    { name: "Cautious", value: 1.15 },
    { name: "Balanced", value: THRESHOLD_DEFAULT },
    { name: "Late", value: 1.03 },
  ];
  const isPreset = !customThr && PRESETS.some((p) => Math.abs(p.value - threshold) < 0.001);
  const cusVal = customThr || isPreset ? thrText : threshold.toFixed(2);
  const customValid = Number(cusVal) >= THRESHOLD_MIN && Number(cusVal) <= THRESHOLD_MAX;
  const bar = (h: number) => `${Math.min(100, Math.max(0, ((h - 1) / 0.5) * 100))}%`;

  const primary = (() => {
    if (step === 1)
      return session ? (
        <button type="button" className="btn btn-primary" onClick={() => setViewStep(null)}>Continue</button>
      ) : (
        <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => run("signin", () => signIn(address, (a) => signMessage.mutateAsync(a)))}>
          {busy === "signin" ? "Waiting for signature…" : "Sign message"}
        </button>
      );
    if (step === 2)
      return giverApproved ? (
        <button type="button" className="btn btn-primary" onClick={() => setViewStep(null)}>Continue</button>
      ) : (
        <button type="button" className="btn btn-primary" disabled={!!busy || wrongChain} onClick={() => run("giver", () => approveGiver(true))}>
          {busy === "giver" ? "Confirm in your wallet…" : "Approve in wallet"}
        </button>
      );
    if (step === 3)
      return (
        <button type="button" className="btn btn-primary" disabled={!!busy || wrongChain} onClick={() => run("budget", async () => setAllowance(budgetRaw()))}>
          {busy === "budget" ? "Confirm in your wallet…" : `Approve ${budget || 0} USDC`}
        </button>
      );
    return (
      <button
        type="button"
        className="btn btn-primary"
        disabled={!!busy || (customThr && !customValid)}
        onClick={() =>
          run("activate", async () => {
            await postJson("/api/me/register");
            if (threshold !== THRESHOLD_DEFAULT || (user && threshold !== savedThr)) {
              await postJson("/api/me/settings", { safetyThreshold: threshold });
            }
          }, "The guard is on. It checks your loan every 5 minutes.")
        }
      >
        {busy === "activate" ? "Turning on…" : paused ? "Resume guard" : "Turn on guard"}
      </button>
    );
  })();

  return (
    <>
      {banner}
      <section className="gs" aria-label="Turn on the guard">
        <div className="gs-card">
          <header className="gs-head">
            <div className="gs-bar" role="list" aria-label="Setup progress">
              {names.map((name, i) => {
                const k = i + 1;
                const cls = done[i] ? "d" : k === current ? "n" : "";
                return (
                  <button
                    key={name}
                    type="button"
                    role="listitem"
                    className={`${cls}${k === step ? " v" : ""}`}
                    disabled={k > current}
                    aria-label={`Step ${k}: ${name}${done[i] ? ", done" : k === current ? ", current" : ""}`}
                    aria-current={k === step ? "step" : undefined}
                    onClick={() => setViewStep(k)}
                  />
                );
              })}
            </div>
            <span className="gs-k">Step {step} of 4 · {names[step - 1]}</span>
          </header>

          <div className="gs-body">
            {step === 1 && (
              <>
                <h1>Confirm this is your wallet</h1>
                <p className="gs-lead">Sign a short message. It isn&apos;t a transaction: no fee, nothing moves.</p>
                <div className="gs-content">
                  <div className="gs-wallet">
                    <span className="av" aria-hidden="true" />
                    <span className="g-mono">{short(address)}</span>
                    <span className="net">Base</span>
                    <button type="button" className="cp" aria-label="Copy address" onClick={() => navigator.clipboard?.writeText(address)}>
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="2" /><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" /></svg>
                    </button>
                  </div>
                </div>
              </>
            )}
            {step === 2 && (
              <>
                <h1>Let Aave accept repays from the guard</h1>
                <p className="gs-lead">You approve Aave&apos;s own Giver contract on your position. The guard can only reach your loan through it.</p>
                <div className="gs-content">
                  <div className="g-can">
                    <div className="g-box"><span className="g-lbl">It can</span><ul><li><Check />Repay your USDC debt</li><li><Check />Add collateral</li></ul></div>
                    <div className="g-box"><span className="g-lbl">It can&apos;t</span><ul><li><Cross />Withdraw your stocks</li><li><Cross />Borrow more</li></ul></div>
                  </div>
                  <dl className="g-kv">
                    <dt>Contract</dt><dd>Aave Giver · <a className="g-mono" href={scan(GIVER)} target="_blank" rel="noreferrer">{short(GIVER)}</a></dd>
                    <dt>Network fee</dt><dd>A few cents on Base</dd>
                  </dl>
                </div>
              </>
            )}
            {step === 3 && (
              <>
                <h1>How much can the guard use?</h1>
                <p className="gs-lead">The most it may pull from your wallet, 2 USDC at a time, only to repay your loan.</p>
                <div className="gs-content">
                  <div className="gs-abox">
                    <div className="row">
                      <label className="gs-k" htmlFor="gs-bud">Budget</label>
                      <span className="gs-k">
                        Wallet {usdc(balanceRaw)} USDC
                        <button type="button" className="max" onClick={() => setBudget(formatUnits(balanceRaw, USDC_DECIMALS))}>MAX</button>
                      </span>
                    </div>
                    <div className="row mid">
                      <input id="gs-bud" type="number" min="0" step="1" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} />
                      <span className="tok"><i aria-hidden="true">$</i>USDC</span>
                    </div>
                    <div className="row">
                      <span className="gs-k">≈ {repays} repays of 2 USDC</span>
                      <span className="gs-k">{allowanceRaw > 0n ? `Approved now: ${usdc(allowanceRaw)} USDC` : "Used only to repay"}</span>
                    </div>
                  </div>
                  <div className="g-quick" role="group" aria-label="Quick amounts">
                    {["6", "10", "20"].map((v) => (
                      <button key={v} type="button" className={budget === v ? "on" : ""} aria-pressed={budget === v} onClick={() => setBudget(v)}>{v} USDC</button>
                    ))}
                  </div>
                  <dl className="g-kv">
                    <dt>Spender</dt><dd>Overnight agent · <a className="g-mono" href={scan(AGENT)} target="_blank" rel="noreferrer">{short(AGENT)}</a></dd>
                  </dl>
                </div>
              </>
            )}
            {step === 4 && (
              <>
                <h1>{paused ? "Turn the guard back on?" : "When should the guard step in?"}</h1>
                <p className="gs-lead">When your health factor drops below this line while prices are frozen, the guard repays 2 USDC.</p>
                <div className="gs-content">
                  <div className="gs-rbar" aria-hidden="true">
                    <span className="g" />
                    {hf !== null && <span className="m you" style={{ left: bar(hf) }}><span>You {hf.toFixed(3)}</span></span>}
                    <span className="m gd" style={{ left: bar(threshold) }}><span>Guard {threshold.toFixed(2)}</span></span>
                  </div>
                  <div className="gs-pre" role="radiogroup" aria-label="When to step in">
                    {PRESETS.map((p) => {
                      const on = !customThr && Math.abs(p.value - threshold) < 0.001;
                      return (
                        <button key={p.name} type="button" role="radio" aria-checked={on} className={on ? "on" : ""} onClick={() => { setCustomThr(false); setThr(p.value); setThrText(p.value.toFixed(2)); }}>
                          <strong>{p.name}</strong>
                          <b>{p.value.toFixed(2)}</b>
                          <span>{stepsInText(p.value)}</span>
                        </button>
                      );
                    })}
                    <label className={`cus${customThr || !isPreset ? " on" : ""}`}>
                      <strong>Custom</strong>
                      <input
                        type="number"
                        min={THRESHOLD_MIN}
                        max={THRESHOLD_MAX}
                        step="0.01"
                        inputMode="decimal"
                        value={cusVal}
                        aria-label="Custom threshold"
                        onFocus={() => { setCustomThr(true); setThrText(cusVal); if (customValid) setThr(round2(Number(cusVal))); }}
                        onChange={(e) => {
                          setCustomThr(true);
                          setThrText(e.target.value);
                          const v = Number(e.target.value);
                          if (v >= THRESHOLD_MIN && v <= THRESHOLD_MAX) setThr(round2(v));
                        }}
                      />
                      <span>{customValid ? stepsInText(Number(cusVal)) : `Enter ${THRESHOLD_MIN.toFixed(2)} to ${THRESHOLD_MAX.toFixed(2)}`}</span>
                    </label>
                  </div>
                  <dl className="g-kv">
                    <dt>Checks</dt><dd>Every 5 minutes, all weekend</dd>
                    <dt>Budget</dt><dd className="g-mono">{usdc(allowanceRaw)} USDC</dd>
                  </dl>
                </div>
              </>
            )}
            {noticeEl}
          </div>

          <footer className="gs-foot">
            {step > 1 ? <button type="button" className="g-qt" onClick={() => setViewStep(step - 1)}>Back</button> : <span />}
            {primary}
          </footer>
        </div>

        <aside className="gs-side" aria-label="Your loan">
          <h2>Your loan</h2>
          <dl>
            <dt>Debt</dt><dd>{usdc(debtRaw)} USDC</dd>
            <dt>Health factor</dt><dd className="frost">{hf === null ? "No debt" : hf.toFixed(3)}</dd>
            <dt>In wallet</dt><dd>{usdc(balanceRaw)} USDC</dd>
          </dl>
          <p>{drop !== null ? `${drop.toFixed(1)}% price drop to liquidation. The guard repays before you get there.` : hf === null ? "No USDC debt yet, nothing to protect." : "Below 1.00. This loan can be liquidated now."}</p>
        </aside>
      </section>
      {more}
    </>
  );
}
