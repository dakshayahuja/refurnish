import { useAtomValue } from "@effect/atom-react";
import { collectLimitAccounts, collectLimitPools } from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import * as Schema from "effect/Schema";
import { memo } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import {
  type LimitReading,
  limitReading,
  limitResetsAt,
  type UsageTone,
} from "../chat/ThreadDetailsUsage.logic";
import { providerClients } from "../settings/providerDriverMeta";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { useSidebarMobile } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  accountTag,
  isScoped,
  type MeterRow,
  meterRows,
  type MeterSegment,
  meterSegments,
  sessionHours,
} from "../usage/meterReadings";

// Quick to open: the card is the reason to point at a row.
const CARD_DELAY_MS = 120;

const EXPANDED_KEY = "classic:sidebar:limits-expanded";

const textTone = (tone: UsageTone) =>
  tone === "error"
    ? "text-destructive-foreground"
    : tone === "warning"
      ? "text-warning-foreground"
      : undefined;

const fillTone = (tone: UsageTone) =>
  tone === "error"
    ? "bg-destructive"
    : tone === "warning"
      ? "bg-warning"
      : "bg-sidebar-foreground/45";

/**
 * What is left of each provider's limit, under the thread list. It reads the snapshots the
 * servers push and sends no requests, like the Usage page's meters, whose rows it shares.
 */
export const SidebarLimits = memo(function SidebarLimits() {
  const gt = useGT();
  const m = useMessages();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const [expanded, setExpanded] = useLocalStorage(EXPANDED_KEY, true, Schema.Boolean);
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const rows = meterRows(
    collectLimitPools(collectLimitAccounts(presentations), now),
    now,
    showUsed,
  );
  if (rows.length === 0) return null;

  const labelOf = (row: MeterRow) =>
    providerClients.get(row.pool.driver)?.label ?? String(row.pool.driver);
  const timeUntil = (reading: LimitReading) => {
    const resetsAt = limitResetsAt(reading);
    const left = resetsAt === undefined ? Number.NaN : Date.parse(resetsAt) - now;
    return left > 0 ? formatDuration(left, m) : null;
  };
  const valueOf = (percent: number) =>
    showUsed ? gt`${{ used: percent }}% used` : gt`${{ left: percent }}% left`;
  const lowest = rows.reduce((low, row) => (row.reading.left < low.reading.left ? row : low));

  return (
    <section
      data-sidebar-limits=""
      aria-label={gt`Limits`}
      className="flex flex-col group-data-[collapsible=icon]:hidden"
    >
      <div className="mx-0.5 h-8">
        <CollapsibleSectionHeader
          expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          variant="plain"
        >
          {gt`Limits`}
          {/* Closed, the heading still says which limit is about to run out. */}
          {!expanded && lowest.reading.tone !== null ? (
            <span
              className={cn(
                "ms-1.5 text-inbox-detail font-normal tabular-nums",
                textTone(lowest.reading.tone),
              )}
            >
              {`${labelOf(lowest)} ${lowest.reading.displayed}%`}
            </span>
          ) : null}
        </CollapsibleSectionHeader>
      </div>
      {expanded ? (
        <ul className="flex flex-col gap-px">
          {rows.map((row) => {
            const label = labelOf(row);
            const reset = timeUntil(row.reading);
            return (
              <li key={row.key} className="list-none">
                <Tooltip>
                  <TooltipTrigger
                    delay={CARD_DELAY_MS}
                    render={
                      <Link
                        to="/usage"
                        onClick={() => {
                          if (isMobile) setOpenMobile(false);
                        }}
                        aria-label={[
                          `${label} ${row.binding.label}: ${valueOf(row.reading.displayed)}`,
                          ...(reset ? [gt`Resets in ${{ duration: reset }}`] : []),
                          gt`Open usage`,
                        ].join(". ")}
                        className="flex h-7 items-center gap-2 rounded-md px-2 text-xs text-sidebar-foreground outline-none hover:bg-sidebar-row-hover focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
                      />
                    }
                  >
                    <ProviderInstanceIcon
                      driverKind={row.pool.driver}
                      displayName={label}
                      indicatorBackground="var(--sidebar)"
                      className="size-4 shrink-0"
                      iconClassName="size-3.5"
                    />
                    <span className="w-16 shrink-0 truncate">{label}</span>
                    <LimitBar segments={row.segments} className="flex-1" />
                    <span
                      className={cn(
                        "w-8 shrink-0 text-end tabular-nums",
                        textTone(row.reading.tone),
                      )}
                    >
                      {row.reading.displayed}%
                    </span>
                    <span className="w-12 shrink-0 truncate text-end text-inbox-detail tabular-nums text-muted-foreground">
                      {reset}
                    </span>
                  </TooltipTrigger>
                  <TooltipPopup side="right" align="end" sideOffset={10}>
                    <LimitCard
                      row={row}
                      label={label}
                      now={now}
                      showUsed={showUsed}
                      valueOf={valueOf}
                      timeUntil={timeUntil}
                    />
                  </TooltipPopup>
                </Tooltip>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
});

/** One segment per account, filled to what it has left. */
function LimitBar({
  segments,
  className,
}: {
  readonly segments: readonly MeterSegment[];
  readonly className?: string;
}) {
  return (
    <span aria-hidden className={cn("flex h-1.5 min-w-0 gap-0.5", className)}>
      {segments.map((segment) => (
        <span
          key={segment.key}
          className="min-w-0 flex-1 overflow-hidden rounded-full bg-sidebar-foreground/10"
        >
          <span
            className={cn("block h-full rounded-full", fillTone(segment.tone))}
            style={{ width: `${segment.displayed}%` }}
          />
        </span>
      ))}
    </span>
  );
}

/** One provider's limits: each window with its reset, each account's share, and saved resets. */
function LimitCard({
  row,
  label,
  now,
  showUsed,
  valueOf,
  timeUntil,
}: {
  readonly row: MeterRow;
  readonly label: string;
  readonly now: number;
  readonly showUsed: boolean;
  readonly valueOf: (percent: number) => string;
  readonly timeUntil: (reading: LimitReading) => string | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const untilReset = (resetsAt: string | undefined) => {
    const left = resetsAt === undefined ? Number.NaN : Date.parse(resetsAt) - now;
    return left > 0 ? formatDuration(left, m) : null;
  };
  const credits = row.pool.accounts.flatMap((account) =>
    account.limits.resetCredits ? [{ account, credits: account.limits.resetCredits }] : [],
  );
  return (
    <div className="flex w-72 flex-col gap-3 p-1.5 text-xs tabular-nums">
      <div className="text-sm font-medium">{label}</div>
      {row.windows.map((window) => {
        const reading = limitReading(window, now, showUsed);
        const reset = timeUntil(reading);
        const resetsAt = limitResetsAt(reading);
        const segments = meterSegments(window, showUsed);
        const hours = sessionHours(window);
        return (
          <div key={`${window.kind}:${window.id}`} className="flex flex-col gap-1">
            <div className="flex justify-between gap-4">
              <span>
                {hours === null ? window.label : gt`${{ limit: window.label }} · ${{ hours }}h`}
              </span>
              <span className={cn("shrink-0 font-medium", textTone(reading.tone))}>
                {valueOf(reading.displayed)}
              </span>
            </div>
            <LimitBar segments={segments} />
            {reset && resetsAt !== undefined ? (
              <div className="flex justify-between gap-4 text-muted-foreground">
                <span>{gt`Resets in ${{ duration: reset }}`}</span>
                <span>{formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m)}</span>
              </div>
            ) : null}
            {segments.length > 1 && !isScoped(window)
              ? segments.map((segment) => (
                  <div
                    key={segment.key}
                    className="flex justify-between gap-4 text-muted-foreground"
                  >
                    <span className="min-w-0 truncate">{segment.tag}</span>
                    <span className="shrink-0">
                      {[`${segment.displayed}%`, untilReset(segment.window?.resetsAt)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                ))
              : null}
          </div>
        );
      })}
      {credits.length > 0 ? (
        <div className="flex flex-col gap-1 border-t border-border/60 pt-2">
          {credits.map(({ account, credits: { availableCount, nextExpiresAt } }) => {
            const expires = untilReset(nextExpiresAt);
            return (
              <div key={account.key} className="flex justify-between gap-4">
                <span className="min-w-0 truncate">
                  {[gt`Resets available`, credits.length > 1 ? accountTag(account) : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="shrink-0">
                  {availableCount > 0 && expires
                    ? gt`${{ count: availableCount }}, expires in ${{ duration: expires }}`
                    : availableCount}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
