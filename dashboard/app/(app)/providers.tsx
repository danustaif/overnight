"use client";

import { useEffect, useState } from "react";
import { WagmiProvider, type State } from "wagmi";
import { reconnect, getConnection } from "wagmi/actions";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { wagmiConfig } from "../../lib/wagmi";

export function Providers({ children, initialState }: { children: React.ReactNode; initialState?: State }) {
  // TanStack Query is the data layer for every read on the page: wagmi's contract reads and our
  // /api/me and /api/status queries. A short staleTime avoids a refetch storm on focus/refresh.
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 5_000 } } }));

  // Some wallets (Rabby, seen in testing) don't answer a tab that loaded in the background, so
  // wagmi's reconnect-on-load fails and the user looks disconnected. Retry once the tab is visible.
  useEffect(() => {
    const retry = () => {
      if (document.visibilityState === "visible" && getConnection(wagmiConfig).status === "disconnected") {
        reconnect(wagmiConfig);
      }
    };
    document.addEventListener("visibilitychange", retry);
    return () => document.removeEventListener("visibilitychange", retry);
  }, []);

  return (
    <WagmiProvider config={wagmiConfig} initialState={initialState}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
