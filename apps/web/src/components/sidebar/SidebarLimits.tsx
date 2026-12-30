import { useAtomValue } from "@effect/atom-react";
import { collectLimitAccounts, collectLimitPools } from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import * as Schema from "effect/Schema";
import { Fragment, memo } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { type LimitReading, limitResetsAt, type UsageTone } from "../chat/ThreadDetailsUsage.logic";
import { providerClients } from "../settings/providerDriverMeta";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { useSidebarMobile } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  accountTag,
  type MeterRow,
  meterRows,
  type MeterSegment,
  meterSegments,
  roomiestAccount,
  runsOutAt,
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
 * What is left of each provider's limit, under the thread list. With several accounts it reads the
 * one with the most left, the one to use next: their average is no one's limit. The card names it. It reads the snapshots the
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
  ).map((row) => {
    const provider = providerClients.get(row.pool.driver)?.label ?? String(row.pool.driver);
    const roomiest = roomiestAccount(row, now, showUsed);
    const account = roomiest?.segment.tag ?? null;
    return {
      row,
      provider,
      name: account === null ? provider : `${provider} ${account}`,
      window: roomiest?.window ?? row.binding,
      reading: roomiest?.reading ?? row.reading,
      segments: roomiest ? [roomiest.segment] : row.segments,
    };
  });
  if (rows.length === 0) return null;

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
          variant="section"
          tone={expanded ? "strong" : "muted"}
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
              {`${lowest.name} ${lowest.reading.displayed}%`}
            </span>
          ) : null}
        </CollapsibleSectionHeader>
      </div>
      {expanded ? (
        <ul className="flex flex-col gap-px">
          {rows.map(({ row, provider, name, window, reading, segments }) => {
            const reset = timeUntil(reading);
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
                          `${name} ${window.label}: ${valueOf(reading.displayed)}`,
                          ...(reset ? [gt`Resets in ${{ duration: reset }}`] : []),
                          gt`Open usage`,
                        ].join(". ")}
                        className="flex h-7 items-center gap-2 rounded-md px-2 text-xs text-sidebar-foreground outline-none hover:bg-sidebar-row-hover focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
                      />
                    }
                  >
                    <ProviderInstanceIcon
                      driverKind={row.pool.driver}
                      displayName={provider}
                      indicatorBackground="var(--sidebar)"
                      className="size-4 shrink-0"
                      iconClassName="size-3.5"
                    />
                    <span className="w-16 shrink-0 truncate">{provider}</span>
                    <LimitBar segments={segments} className="flex-1" />
                    <span
                      className={cn("w-8 shrink-0 text-end tabular-nums", textTone(reading.tone))}
                    >
                      {reading.displayed}%
                    </span>
                    <span className="w-12 shrink-0 truncate text-end text-inbox-detail tabular-nums text-muted-foreground">
                      {reset}
                    </span>
                  </TooltipTrigger>
                  <TooltipPopup side="right" align="end" sideOffset={10}>
                    <LimitCard row={row} label={provider} now={now} showUsed={showUsed} />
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

/**
 * One provider's limits, account by account: what each window has left and when it starts over.
 * It shows no totals, since work runs on one account at a time.
 */
function LimitCard({
  row,
  label,
  now,
  showUsed,
}: {
  readonly row: MeterRow;
  readonly label: string;
  readonly now: number;
  readonly showUsed: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const untilReset = (resetsAt: string | undefined) => {
    const left = resetsAt === undefined ? Number.NaN : Date.parse(resetsAt) - now;
    return left > 0 ? formatDuration(left, m) : null;
  };
  const limits = row.windows.flatMap((window) =>
    meterSegments(window, showUsed).map((segment) => ({ window, segment })),
  );
  const accounts = row.pool.accounts.flatMap((account) => {
    const own = limits.filter(({ segment }) => segment.key === account.key);
    const credits = account.limits.resetCredits;
    return own.length > 0 || credits ? [{ account, own, credits }] : [];
  });
  return (
    <div className="grid w-72 grid-cols-[auto_1fr_auto_auto] items-center gap-x-3 gap-y-1.5 p-1.5 text-xs tabular-nums">
      <span className="col-span-2 text-sm font-medium">{label}</span>
      <span className="text-end text-muted-foreground">{showUsed ? gt`Used` : gt`Left`}</span>
      <span className="text-end text-muted-foreground">{gt`Resets in`}</span>
      {accounts.map(({ account, own, credits }, index) => {
        const expires = untilReset(credits?.nextExpiresAt);
        return (
          <Fragment key={account.key}>
            {accounts.length > 1 ? (
              <span
                className={cn(
                  "col-span-4 truncate font-medium",
                  index > 0 && "mt-1 border-t border-border/60 pt-2",
                )}
              >
                {own[0]?.segment.tag ?? accountTag(account)}
              </span>
            ) : null}
            {own.map(({ window, segment }) => {
              const hours = sessionHours(window);
              const runsOut = segment.window && runsOutAt(segment.window, now);
              return (
                <Fragment key={`${window.kind}:${window.id}`}>
                  <span className="max-w-28 truncate text-muted-foreground">
                    {hours === null ? window.label : gt`${{ limit: window.label }} · ${{ hours }}h`}
                  </span>
                  <LimitBar segments={[segment]} />
                  <span className={cn("text-end font-medium", textTone(segment.tone))}>
                    {segment.displayed}%
                  </span>
                  <span className="text-end text-muted-foreground">
                    {untilReset(segment.window?.resetsAt) ?? "–"}
                  </span>
                  {runsOut ? (
                    <span className="col-span-4 text-warning-foreground">
                      {gt`Runs out about ${{
                        time: formatUpcomingTimestamp(
                          new Date(runsOut).toISOString(),
                          timestampFormat,
                          now,
                          undefined,
                          m,
                        ),
                      }}`}
                    </span>
                  ) : null}
                </Fragment>
              );
            })}
            {credits ? (
              <span className="col-span-4 flex justify-between gap-4 text-muted-foreground">
                <span>{gt`Resets available`}</span>
                <span>
                  {credits.availableCount > 0 && expires
                    ? gt`${{ count: credits.availableCount }}, expires in ${{ duration: expires }}`
                    : credits.availableCount}
                </span>
              </span>
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}
