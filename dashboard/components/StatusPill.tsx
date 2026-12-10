"use client";

import { useQuery } from "@tanstack/react-query";

export type ServiceStatus = {
  workerOnline: boolean;
  workerLastSeen: string | null;
  dryRun: boolean | null;
  killed: boolean;
  oracleFrozen: boolean;
  activeUsers: number;
  agentMismatch: boolean;
  agent: string;
};

export function useServiceStatus() {
  return useQuery<ServiceStatus>({
    queryKey: ["status"],
    queryFn: () => fetch("/api/status").then((r) => (r.ok ? r.json() : Promise.reject(new Error("status unavailable")))),
    refetchInterval: 30_000,
  });
}

export function StatusPill() {
  const { data, isError } = useServiceStatus();
  if (isError) return <span className="pill pill-critical">Status unavailable</span>;
  if (!data) return <span className="pill">Checking service</span>;

  const guard = data.killed
    ? { label: "Guard paused by operator", tone: "critical" }
    : !data.workerOnline
      ? { label: "Guard offline", tone: "critical" }
      : data.dryRun
        ? { label: "Guard on watch (dry run)", tone: "warning" }
        : { label: "Guard on watch", tone: "good" };

  return (
    <span className={`pill pill-${guard.tone}`} title={data.workerLastSeen ? `Last check ${new Date(data.workerLastSeen).toLocaleString()}` : undefined}>
      <span className="dot" aria-hidden />
      {guard.label}
      <span className="pill-sep" aria-hidden />
      {data.oracleFrozen ? "Prices frozen" : "Prices live"}
    </span>
  );
}
