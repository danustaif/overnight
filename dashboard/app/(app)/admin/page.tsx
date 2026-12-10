"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { postJson, errorMessage, describeEvent, type EventRow } from "../../../lib/client";
import { useServiceStatus } from "../../../components/StatusPill";

type AdminUser = {
  address: string;
  enabled: boolean;
  safety_threshold: string;
  simulate_freeze: boolean;
  last_health_factor: string | null;
  last_checked_at: string | null;
  last_status: string | null;
};
type AdminData = { users: AdminUser[]; events: (EventRow & { address: string | null })[] };

export default function Admin() {
  const queryClient = useQueryClient();
  const status = useServiceStatus();
  const [error, setError] = useState<string | null>(null);
  const data = useQuery<AdminData>({
    queryKey: ["admin"],
    queryFn: async () => {
      const r = await fetch("/api/admin");
      const body = await r.json();
      if (!r.ok) throw new Error(body.error);
      return body;
    },
    refetchInterval: 15_000,
    retry: false,
  });

  async function act(body: unknown) {
    setError(null);
    try {
      await postJson("/api/admin", body);
    } catch (err) {
      setError(errorMessage(err));
    }
    queryClient.invalidateQueries({ queryKey: ["admin"] });
    queryClient.invalidateQueries({ queryKey: ["status"] });
  }

  if (data.isError) {
    return (
      <main className="prose">
        <h1>Operator console</h1>
        <p>
          {data.error.message === "Admins only"
            ? "This wallet isn't on the operator list."
            : "Connect and sign in with an operator wallet on the home page, then come back here."}
        </p>
      </main>
    );
  }

  return (
    <main className="admin">
      <h1>Operator console</h1>

      <div className="banner">
        <p>
          {status.data?.killed
            ? "The guard is paused for everyone. No checks or repays run until you resume it."
            : "The guard is running. Pausing stops every check and repay for every user on the next cycle."}
        </p>
        <button className={`btn ${status.data?.killed ? "btn-primary" : "btn-danger"}`} onClick={() => act({ action: status.data?.killed ? "resume" : "kill" })}>
          {status.data?.killed ? "Resume guard" : "Pause guard for everyone"}
        </button>
      </div>
      {error && <p className="notice notice-critical">{error}</p>}

      <h2>Users</h2>
      <table>
        <thead>
          <tr>
            <th>Wallet</th>
            <th>State</th>
            <th>Threshold</th>
            <th>Last health factor</th>
            <th>Last check</th>
            <th>Demo freeze</th>
          </tr>
        </thead>
        <tbody>
          {data.data?.users.map((u) => (
            <tr key={u.address}>
              <td><a href={`https://basescan.org/address/${u.address}`} target="_blank" rel="noreferrer">{u.address.slice(0, 10)}…</a></td>
              <td>{u.enabled ? "On" : "Paused"}</td>
              <td>{u.safety_threshold}</td>
              <td>{u.last_health_factor ? Number(u.last_health_factor).toFixed(3) : "No debt"}</td>
              <td title={u.last_status ?? ""}>{u.last_checked_at ? new Date(u.last_checked_at).toLocaleTimeString() : "Never"}</td>
              <td>
                <button className="btn btn-quiet" onClick={() => act({ action: "simulate", address: u.address, simulateFreeze: !u.simulate_freeze })}>
                  {u.simulate_freeze ? "Stop simulating" : "Simulate freeze"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">
        Simulate freeze treats prices as frozen for one wallet so a demo can show a real repay on a weekday. Every repay it
        causes is labelled as a simulation in that user&apos;s activity.
      </p>

      <h2>Recent events</h2>
      <ul className="admin-events">
        {data.data?.events.map((e) => (
          <li key={e.id}>
            <time>{new Date(e.created_at).toLocaleString()}</time> <strong>{e.type}</strong>{" "}
            {e.address ? `${e.address.slice(0, 10)}… ` : ""}
            {e.address ? describeEvent(e) : JSON.stringify(e.payload)}
          </li>
        ))}
      </ul>
    </main>
  );
}
