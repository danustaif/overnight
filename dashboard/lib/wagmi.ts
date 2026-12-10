import { createConfig, createStorage, cookieStorage, http } from "wagmi";
import { base } from "wagmi/chains";
import { baseAccount, injected } from "wagmi/connectors";

// A factory, not a module-level config: on the server one module instance serves every request, and
// WagmiProvider's hydrate() writes the request's cookie state into the config's store. A shared config
// kept the last visitor's connection, so a visitor without a cookie got another visitor's wallet address
// in their server-rendered HTML (and a hydration mismatch). One config per request on the server, one
// per tab in the browser (providers.tsx keeps it in useState), as wagmi's Next.js guide does.
export const getConfig = () => createConfig({
  chains: [base],
  connectors: [
    // The sponsor's wallet first: Base Account, now documented as Coinbase Wallet SDK
    // (docs.cdp.coinbase.com/coinbase-wallet). Connect + Sign-In With Ethereum in one popup.
    baseAccount({
      appName: "Overnight",
      // Shown in the Base Account popup. Absolute URL; the connector only runs in the browser.
      appLogoUrl: typeof window === "undefined" ? null : `${window.location.origin}/overnight-icon-512.png`,
    }),
    // Existing browser wallets (Rabby, MetaMask, Coinbase Wallet extension…), where most
    // Aave V4 positions already live. EIP-6963 discovery adds each one by name.
    injected(),
  ],
  transports: { [base.id]: http() },
  ssr: true,
  // Cookies, not localStorage, so the server can render the connected state on refresh
  // (cookieToInitialState in app/(app)/layout.tsx) instead of flashing "Connect wallet".
  storage: createStorage({ storage: cookieStorage }),
});
