"use client";

import { useEffect, useRef, useState } from "react";
import { useConnection, useConnect, useConnectors, useDisconnect } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { signInWithBase, errorMessage } from "../lib/client";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function ConnectButton() {
  const { address, isConnected, isReconnecting } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // Close the menu on an outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  // "reconnecting" with an address = restored from the cookie after a refresh: still this wallet.
  if (address && (isConnected || isReconnecting)) {
    return (
      <div className="connect" ref={box}>
        <button type="button" className="wallet-pill" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
          <i aria-hidden="true" />
          {short(address)}
        </button>
        {open && (
          <div className="connect-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              className="connect-option"
              onClick={async () => {
                setOpen(false);
                await fetch("/api/auth/logout", { method: "POST" });
                disconnect.mutate();
                queryClient.invalidateQueries({ queryKey: ["me"] });
              }}
            >
              Disconnect and sign out
            </button>
          </div>
        )}
      </div>
    );
  }

  const baseConnector = connectors.find((c) => c.id === "baseAccount");
  // EIP-6963 announces each installed wallet by name; drop the generic "Injected" entry when it does.
  const named = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
  const browserWallets = named.length ? named : connectors.filter((c) => c.id === "injected");

  async function withBase() {
    if (!baseConnector) return;
    setBusy(true);
    setError(null);
    try {
      await signInWithBase(
        () => connect.mutateAsync({ connector: baseConnector }),
        () => baseConnector.getProvider(),
      );
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ["me"] });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="connect" ref={box}>
      <button type="button" className="btn btn-primary" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
        Connect wallet
      </button>
      {open && (
        <div className="connect-menu" role="menu">
          {baseConnector && (
            <button type="button" role="menuitem" className="connect-option connect-base" disabled={busy || connect.isPending} onClick={withBase}>
              <span>{busy ? "Waiting for Base…" : "Sign in with Base"}</span>
              <small>Base Account. Connects and signs in at once.</small>
            </button>
          )}
          {browserWallets.length > 0 && <p className="connect-label">Browser wallets</p>}
          {browserWallets.map((c) => (
            <button
              key={c.uid}
              type="button"
              role="menuitem"
              className="connect-option"
              disabled={busy || connect.isPending}
              onClick={() => connect.mutate({ connector: c }, { onSuccess: () => setOpen(false), onError: (e) => setError(errorMessage(e)) })}
            >
              {c.id === "injected" ? "Browser wallet" : c.name}
            </button>
          ))}
          {error && <p className="form-error">{error}</p>}
        </div>
      )}
    </div>
  );
}
