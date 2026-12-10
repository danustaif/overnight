import { createConfig, createStorage, cookieStorage, http } from "wagmi";
import { base } from "wagmi/chains";
import { baseAccount, injected } from "wagmi/connectors";

export const wagmiConfig = createConfig({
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
