import { useAtomValue } from "@effect/atom-react";
import { collectLimitAccounts, collectLimitPools } from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import * as Schema from "effect/Schema";
import { memo } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import {
  type LimitReading,
  limitReading,
  limitResetsAt,
  type UsageTone,
} from "../chat/ThreadDetailsUsage.logic";
import { providerClients } from "../settings/providerDriverMeta";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { type MeterRow, meterRows, meterSegments } from "../usage/meterReadings";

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
                <SharedTooltipTrigger
                  side="right"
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
                  label={
                    <LimitDetails
                      row={row}
                      now={now}
                      showUsed={showUsed}
                      valueOf={valueOf}
                      timeUntil={timeUntil}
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
                  <span className="w-14 shrink-0 truncate">{label}</span>
                  <span aria-hidden className="flex h-1.5 min-w-0 flex-1 gap-0.5">
                    {row.segments.map((segment) => (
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
                  <span
                    className={cn("w-8 shrink-0 text-end tabular-nums", textTone(row.reading.tone))}
                  >
                    {row.reading.displayed}%
                  </span>
                  <span className="w-12 shrink-0 truncate text-end text-inbox-detail tabular-nums text-muted-foreground">
                    {reset}
                  </span>
                </SharedTooltipTrigger>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
});

/** Every window the provider reports, and each account's share when it pools several. */
function LimitDetails({
  row,
  now,
  showUsed,
  valueOf,
  timeUntil,
}: {
  readonly row: MeterRow;
  readonly now: number;
  readonly showUsed: boolean;
  readonly valueOf: (percent: number) => string;
  readonly timeUntil: (reading: LimitReading) => string | null;
}) {
  return (
    <div className="flex flex-col gap-1.5 py-0.5">
      {row.windows.map((window) => {
        const reading = limitReading(window, now, showUsed);
        const reset = timeUntil(reading);
        const segments = meterSegments(window, showUsed);
        return (
          <div key={`${window.kind}:${window.id}`}>
            <div className="flex justify-between gap-4 tabular-nums">
              <span>{window.label}</span>
              <span>{[valueOf(reading.displayed), reset].filter(Boolean).join(" · ")}</span>
            </div>
            {segments.length > 1
              ? segments.map((segment) => (
                  <div
                    key={segment.key}
                    className="flex justify-between gap-4 ps-2 tabular-nums opacity-70"
                  >
                    <span>{segment.tag}</span>
                    <span>{`${segment.displayed}%`}</span>
                  </div>
                ))
              : null}
          </div>
        );
      })}
    </div>
  );
}
