import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import {
  displayLimitWindows,
  elapsedShare,
  paceOf,
  remainingPercent,
  usageLimitDisplayPercent,
  type LimitAccount,
  type LimitPool,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";

import {
  limitReading,
  limitTone,
  type LimitReading,
  type UsageTone,
} from "../chat/ThreadDetailsUsage.logic";

export function accountInitials(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local[0] ?? ""}${domain[0] ?? ""}`.toUpperCase() || "?";
}

/** The short name a segment carries: the account's own name, else its email initials. */
export function accountTag(account: LimitAccount): string | null {
  return account.displayName ?? (account.email ? accountInitials(account.email) : null);
}

/** Tags for accounts shown side by side: a repeated name adds what tells the accounts apart. */
function accountTags(accounts: readonly LimitAccount[]): readonly (string | null)[] {
  const names = accounts.map(accountTag);
  const details = [
    (account: LimitAccount) => (account.email ? accountInitials(account.email) : undefined),
    (account: LimitAccount) => account.environments[0]?.label ?? account.sourceLabel ?? undefined,
  ];
  return accounts.map((account, index) => {
    const name = names[index]!;
    const twins = accounts.filter((_, other) => names[other] === name);
    if (name === null || twins.length < 2) return name;
    const detail = details.find((read) => new Set(twins.map(read)).size === twins.length);
    const own = detail?.(account);
    return own === undefined || own === name ? name : `${name} · ${own}`;
  });
}

export interface MeterSegment {
  readonly key: string;
  readonly account: LimitAccount;
  /** Null for an account that reads no percentage in this window, such as a $0 spend cap. */
  readonly window: ServerProviderUsageWindow | null;
  readonly tag: string | null;
  readonly left: number;
  readonly displayed: number;
  readonly tone: UsageTone;
}

export interface MeterRow {
  readonly key: string;
  readonly pool: LimitPool;
  /** The window that runs out first; the row's number, segments, pace tick and reset read it. */
  readonly binding: LimitPoolWindow;
  readonly reading: LimitReading;
  readonly segments: readonly MeterSegment[];
  /** Every window the provider reports, binding one included, in display order. */
  readonly windows: readonly LimitPoolWindow[];
}

/**
 * A window scoped to some models (Claude's per model allowance) binds only those models.
 * Antigravity meters Claude and GPT apart from its own Gemini models, in "3p-" windows.
 */
export function isScoped(window: LimitPoolWindow) {
  const member = window.members[0];
  return (
    member?.window.modelIds !== undefined ||
    member?.window.providerIds !== undefined ||
    (member?.account.driver === "antigravity" && window.id.startsWith("3p-"))
  );
}

/**
 * The provider's binding window: the lowest reading among its windows, using the same reading
 * and thresholds as the model picker and the thread details panel. Windows scoped to some models
 * bind the provider only when it reports nothing else.
 */
export function bindingWindow(
  windows: readonly LimitPoolWindow[],
  now: number,
  showUsed: boolean,
): { readonly window: LimitPoolWindow; readonly reading: LimitReading } | null {
  const general = windows.filter((window) => !isScoped(window));
  let best: { window: LimitPoolWindow; reading: LimitReading } | null = null;
  for (const window of general.length > 0 ? general : windows) {
    const reading = limitReading(window, now, showUsed);
    // Windows come shortest first; on a tie the longer one binds, since a spent weekly window
    // is what holds a session at zero.
    if (best === null || reading.left <= best.reading.left) best = { window, reading };
  }
  return best;
}

export function meterSegments(window: LimitPoolWindow, showUsed: boolean): readonly MeterSegment[] {
  const tags = accountTags(window.columns.map((column) => column.account));
  return window.columns.flatMap((column, index): MeterSegment[] => {
    const tag = tags[index]!;
    if (column.window === null) {
      return window.kind === "monthly" && column.account.limits.zeroSpendCap
        ? [
            {
              key: column.account.key,
              account: column.account,
              window: null,
              tag,
              left: 0,
              displayed: 0,
              tone: null,
            },
          ]
        : [];
    }
    const left = remainingPercent(column.window);
    return [
      {
        key: column.account.key,
        account: column.account,
        window: column.window,
        tag,
        left,
        displayed: usageLimitDisplayPercent(left, showUsed),
        tone: limitTone(left, false),
      },
    ];
  });
}

/** One row per provider, however many accounts it pools. */
export function meterRows(
  pools: readonly LimitPool[],
  now: number,
  showUsed: boolean,
): readonly MeterRow[] {
  return pools.flatMap((pool) => {
    const windows = displayLimitWindows(pool);
    const binding = bindingWindow(windows, now, showUsed);
    if (binding === null) return [];
    return [
      {
        key: pool.driver,
        pool,
        binding: binding.window,
        reading: binding.reading,
        segments: meterSegments(binding.window, showUsed),
        windows,
      },
    ];
  });
}

/** An account of a pool, read by the window that stops it first. */
export interface AccountReading {
  readonly segment: MeterSegment;
  readonly window: LimitPoolWindow;
  readonly reading: LimitReading;
}

/**
 * Of a provider's accounts, the one with the most room before any of its limits stops it. Null for
 * a single account, whose limits the row itself reads.
 */
export function roomiestAccount(
  { pool, windows }: MeterRow,
  now: number,
  showUsed: boolean,
): AccountReading | null {
  if (pool.accounts.length < 2) return null;
  const general = windows.filter((window) => !isScoped(window));
  const limits = (general.length > 0 ? general : windows).flatMap((window) =>
    meterSegments(window, showUsed).map((segment) => ({ window, segment })),
  );
  let best: AccountReading | null = null;
  for (const account of pool.accounts) {
    let tightest: (typeof limits)[number] | null = null;
    for (const limit of limits) {
      if (limit.segment.key !== account.key) continue;
      if (tightest === null || limit.segment.left <= tightest.segment.left) tightest = limit;
    }
    if (tightest === null || tightest.segment.window === null) continue;
    if (best !== null && tightest.segment.left <= best.segment.left) continue;
    best = { ...tightest, reading: limitReading(tightest.segment.window, now, showUsed) };
  }
  return best;
}

// Before this share of a window has passed, one long turn would read as a run-out.
const MIN_ELAPSED_SHARE = 0.1;

/**
 * When the window reaches its limit at its average rate so far, or null when it lasts until the
 * reset. Close calls are null too, so the estimate does not flicker around the reset.
 */
export function runsOutAt(window: ServerProviderUsageWindow, now: number): number | null {
  const elapsed = elapsedShare(window, now);
  if (elapsed === null || elapsed < MIN_ELAPSED_SHARE || window.usedPercent >= 100) return null;
  if (window.windowDurationMins === undefined || paceOf(window, now) !== "ahead") return null;
  const elapsedMs = elapsed * window.windowDurationMins * 60_000;
  return now + (elapsedMs * (100 - window.usedPercent)) / window.usedPercent;
}

/** The hours a session window runs, such as 5; the other kinds are named by their length. */
export function sessionHours(window: LimitPoolWindow): number | null {
  const hours = (window.members[0]?.window.windowDurationMins ?? 0) / 60;
  return window.kind === "session" && hours >= 1 && Number.isInteger(hours) ? hours : null;
}

/** Where the even pace tick sits on a meter, in the same direction as its fill. */
export function paceTickPercent(reading: LimitReading, showUsed: boolean): number | null {
  return reading.timeLeft === null ? null : usageLimitDisplayPercent(reading.timeLeft, showUsed);
}
