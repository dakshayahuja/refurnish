import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { useGT, useLocale } from "gt-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { type ReactNode, useLayoutEffect } from "react";
import { cn } from "~/lib/utils";
import {
  animateSidebarLayoutChanges,
  sidebarMarkerId,
  type SidebarListMarker,
} from "../Sidebar.logic";
import { SIDEBAR_SORTABLE_DRAG_DISABLED } from "./SidebarThreadRow";

function SortableSidebarMarker(props: {
  marker: SidebarListMarker;
  className?: string;
  children?: ReactNode;
  stickyBottom?: string | undefined;
  revealOverflow?: boolean;
  "data-testid"?: string;
  "data-sidebar-shelf-heading"?: string | undefined;
}) {
  const { node, setNodeRef, transform, transition } = useSortable({
    id: sidebarMarkerId(props.marker),
    disabled: SIDEBAR_SORTABLE_DRAG_DISABLED,
    animateLayoutChanges: animateSidebarLayoutChanges,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the projected drop box inside the scroll viewport as drag transforms move it
  useLayoutEffect(() => {
    if (props.revealOverflow && transform?.y !== undefined) {
      node.current?.firstElementChild?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [node, props.revealOverflow, transform?.y]);
  return (
    <li
      ref={setNodeRef}
      data-thread-selection-safe
      // Electron's fallback edit menu would offer a document-wide Select All here.
      onContextMenu={(event) => event.preventDefault()}
      data-testid={props["data-testid"]}
      data-sidebar-shelf-heading={props["data-sidebar-shelf-heading"]}
      className={cn("list-none", props.className)}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: props.marker.endsWith("-placeholder") ? "none" : transition,
        visibility: transform?.scaleY === 0 ? "hidden" : undefined,
        bottom: props.stickyBottom,
      }}
    >
      {props.children}
    </li>
  );
}

export function SidebarSectionPlaceholder(props: {
  marker: "active-placeholder" | "settled-placeholder";
  label: string;
  showHint: boolean;
  isDropTarget: boolean;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className="relative mx-0.5 -mb-px h-0"
      // Revealing on every drag scrolls the list out from under the pointer.
      revealOverflow={
        props.marker === "settled-placeholder" && props.showHint && props.isDropTarget
      }
    >
      {props.showHint ? (
        <div
          className={cn(
            "absolute inset-x-0 top-0 flex h-9 items-center justify-center rounded-md bg-sidebar-foreground/5 text-xs text-muted-foreground",
            props.isDropTarget && "bg-sidebar-foreground/10 text-sidebar-foreground",
          )}
        >
          {props.label}
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

export function SidebarDragBoundary(props: {
  marker: "pinned-header" | "pinned-divider";
  /** Leaves room between the sections and the rest. */
  gap?: boolean;
  /** Draws the line in that room; only while a row is carried, so no row moves. */
  divider?: boolean;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className={cn(
        "pointer-events-none relative mx-2 -mb-px",
        props.gap ? "h-[calc(1rem+2px)]" : "h-0",
      )}
    >
      {props.marker === "pinned-divider" && (
        <span
          aria-hidden
          data-drag-boundary
          className={cn(
            "absolute inset-x-0 top-1/2 h-px -translate-y-1/2",
            props.divider && "bg-sidebar-border",
          )}
        />
      )}
    </SortableSidebarMarker>
  );
}

/** Unsent drafts: a heading and its rows as one block, since draft rows are never sorted. */
export function SidebarDraftsSection(props: {
  label: string;
  count: number;
  toggle: { expanded: boolean; onToggle: () => void };
  children: ReactNode;
}) {
  return (
    <SortableSidebarMarker marker="drafts" data-testid="sidebar-drafts" className="relative pt-3">
      <div className="mx-0.5 mb-px h-8">
        <CollapsibleSectionHeader
          data-sidebar-row="shelf:drafts"
          aria-label={`${props.label} ${props.count}`}
          onClick={props.toggle.onToggle}
          expanded={props.toggle.expanded}
          variant="section"
          tone={props.toggle.expanded ? "strong" : "muted"}
          data-testid="sidebar-drafts-shelf-toggle"
        >
          {props.label}
          <span className="ms-1.5 text-inbox-detail font-normal tabular-nums opacity-80">
            {props.count}
          </span>
        </CollapsibleSectionHeader>
      </div>
      <ul role="presentation" className="flex flex-col gap-px">
        {props.children}
      </ul>
    </SortableSidebarMarker>
  );
}

/** Names the day above the settled threads of that day. */
export function SidebarSettledDay({ day }: { day: string }) {
  const gt = useGT();
  const locale = useLocale();
  const [year, month] = day.split("-").map(Number);
  const label =
    day === "today"
      ? gt`Today`
      : day === "yesterday"
        ? gt`Yesterday`
        : day === "week"
          ? gt`This week`
          : day === "older"
            ? gt`Older`
            : new Date(year!, month! - 1).toLocaleDateString(locale, {
                month: "long",
                year: "numeric",
              });
  return (
    <SortableSidebarMarker marker={`settled-day:${day}`} data-testid="sidebar-settled-day">
      <div className="flex h-7 items-end px-2.5 pb-1 text-xs font-medium text-sidebar-muted-foreground">
        {label}
      </div>
    </SortableSidebarMarker>
  );
}

const sectionHeadings = {
  // The Pinned and Groups headings are also drag boundaries, which the drag preview measures
  // one pixel short. A pixel taller with the boundary's negative margin, they sit as the others do.
  "pinned-header": { tone: "strong", className: "-mb-px h-[calc(2rem+1px)]" },
  "groups-header": { tone: "strong", className: "-mb-px h-[calc(2.75rem+1px)] pt-3" },
  "needs-header": { tone: "warning", className: "h-11 pt-3" },
  "working-header": { tone: "info", className: "h-11 pt-3" },
  "idle-header": { tone: "strong", className: "h-11 pt-3" },
  // The drag preview reads the interface scale from these two, so they stay 2rem tall.
  "snoozed-header": { tone: "strong", className: "h-8" },
  "settled-header": { tone: "strong", className: "h-8" },
} as const;

export function SidebarSectionHeader(props: {
  marker: keyof typeof sectionHeadings;
  label: string;
  /** Shown beside the label so every section keeps its divider. */
  count: number;
  /** Shown after the count. */
  mark?: ReactNode;
  className?: string;
  /**
   * Holds the heading this far above the bottom edge until the list scrolls to its rows. Among
   * them it holds to the top edge, so an open shelf can always be closed.
   */
  stickyBottom?: string | undefined;
  dragging?: boolean;
  isDropTarget?: boolean;
  toggle: { expanded: boolean; onToggle: () => void };
}) {
  const shelf = props.marker.replace("-header", "");
  const heading = sectionHeadings[props.marker];
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      data-sidebar-shelf-heading={
        props.marker === "snoozed-header" || props.marker === "settled-header" ? "" : undefined
      }
      stickyBottom={props.stickyBottom}
      className={cn(
        "relative mx-0.5",
        heading.className,
        // Opaque to the list's edges and over the gap below, so no row shows through.
        props.stickyBottom !== undefined &&
          "sticky z-20 mx-0 bg-sidebar surface-grain px-0.5 after:absolute after:inset-x-0 after:top-full after:h-px after:bg-sidebar",
        props.stickyBottom !== undefined && props.toggle.expanded && "top-0",
        props.className,
      )}
    >
      <CollapsibleSectionHeader
        data-sidebar-row={props.count > 0 ? `shelf:${shelf}` : undefined}
        // A mark names its own state, so the content names the button.
        aria-label={props.mark ? undefined : `${props.label} ${props.count}`}
        onClick={props.count > 0 ? props.toggle.onToggle : undefined}
        expanded={props.count > 0 ? props.toggle.expanded : undefined}
        variant="section"
        tone={
          props.isDropTarget
            ? "accent"
            : props.toggle.expanded
              ? heading.tone
              : props.dragging
                ? "emphasized"
                : "muted"
        }
        data-testid={props.count > 0 ? `sidebar-${shelf}-shelf-toggle` : undefined}
      >
        {props.label}
        <span className="ms-1.5 text-inbox-detail font-normal tabular-nums opacity-80">
          {props.count}
        </span>
        {props.mark}
      </CollapsibleSectionHeader>
    </SortableSidebarMarker>
  );
}
