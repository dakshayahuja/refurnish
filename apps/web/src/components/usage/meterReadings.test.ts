import { expect, it } from "vite-plus/test";

import { runsOutAt } from "./meterReadings";

const HOUR = 3_600_000;
const now = Date.parse("2026-01-01T12:00:00.000Z");
/** A 5 hour session, this many hours in. */
const session = (usedPercent: number, hoursIn: number) => ({
  id: "session",
  kind: "session" as const,
  label: "Session",
  usedPercent,
  windowDurationMins: 300,
  resetsAt: new Date(now + (5 - hoursIn) * HOUR).toISOString(),
});

it("estimates a run-out only for a limit that ends before its reset", () => {
  expect(runsOutAt(session(80, 2), now)).toBe(now + HOUR / 2);
  // Lasts until the reset, is too close to call, has barely started, or is already spent.
  expect(runsOutAt(session(30, 2), now)).toBeNull();
  expect(runsOutAt(session(42, 2), now)).toBeNull();
  expect(runsOutAt(session(20, 0.4), now)).toBeNull();
  expect(runsOutAt(session(100, 2), now)).toBeNull();
  // The reset has passed, so the reading is from the window before.
  expect(runsOutAt(session(80, 6), now)).toBeNull();
  expect(runsOutAt({ ...session(80, 2), resetsAt: undefined }, now)).toBeNull();
});
