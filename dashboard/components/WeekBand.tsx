"use client";

import { useEffect, useState } from "react";
import { etClock, hourOfWeek, FREEZE_START_HOUR, FREEZE_END_HOUR, WEEK_HOURS, type EtClock } from "../lib/freeze";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pct = (hours: number) => `${(hours / WEEK_HOURS) * 100}%`;
const pad = (n: number) => String(n).padStart(2, "0");

export function WeekBand() {
  // Rendered after mount only: the server's clock and the visitor's would disagree on "now".
  const [clock, setClock] = useState<EtClock | null>(null);
  useEffect(() => {
    const tick = () => setClock(etClock());
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  return (
    <figure className="week">
      <div
        className="week-track"
        role="img"
        aria-label="A week in New York time. Stock token prices update from Sunday 8pm to Friday 8pm and are frozen from Friday 8pm to Sunday 8pm, while Aave liquidations keep running."
      >
        {DAYS.map((d, i) => (
          <div key={d} className="week-day" style={{ left: pct(i * 24), width: pct(24) }}>
            <span>{d}</span>
          </div>
        ))}
        <div className="week-live-label" style={{ left: pct(0), width: pct(FREEZE_START_HOUR) }}>
          Prices update
        </div>
        <div className="week-frozen" style={{ left: pct(FREEZE_START_HOUR), width: pct(FREEZE_END_HOUR - FREEZE_START_HOUR) }}>
          <span>Prices frozen. Liquidations still run.</span>
        </div>
        {clock && (
          <div className={`week-now ${hourOfWeek(clock) > WEEK_HOURS * 0.7 ? "flip" : ""}`} style={{ left: pct(hourOfWeek(clock)) }}>
            <span>
              Now, {DAYS[clock.weekday]} {pad(clock.hour)}:{pad(clock.minute)} ET
            </span>
          </div>
        )}
      </div>
      <figcaption>
        Chainlink stops updating tokenized stock prices from Friday 8pm to Sunday 8pm New York time, and on NYSE holidays.
        During those hours Aave still values your collateral at Friday&apos;s close, and your loan keeps accruing interest.
      </figcaption>
    </figure>
  );
}
