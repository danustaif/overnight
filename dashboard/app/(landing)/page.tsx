import { MARKUP } from "./markup";
import { LandingRuntime } from "./LandingRuntime";

export default function Landing() {
  return (
    <>
      <div id="og-landing" dangerouslySetInnerHTML={{ __html: MARKUP }} />
      <LandingRuntime />
    </>
  );
}
