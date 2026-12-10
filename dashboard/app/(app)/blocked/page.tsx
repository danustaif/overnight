import Link from "next/link";

export default function Blocked() {
  return (
    <main className="prose">
      <h1>Not available in your region</h1>
      <p>
        Overnight Guardian protects loans against Coinbase tokenized stocks on Aave&apos;s Equities Hub, which are not
        offered to US persons, so this service isn&apos;t either.
      </p>
      <p>
        If you already granted permissions from a wallet, you can still <Link href="/risk">revoke them without this site</Link>.
      </p>
    </main>
  );
}
