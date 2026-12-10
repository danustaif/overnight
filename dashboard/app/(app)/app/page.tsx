import type { Metadata } from "next";
import { Guard } from "../../../components/Guard";

export const metadata: Metadata = { title: "Your guard | Overnight Guardian" };

export default function AppPage() {
  return (
    <main className="app-main">
      <Guard />
    </main>
  );
}
