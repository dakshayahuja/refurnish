import { T } from "gt-react";
import { type ComponentProps, type PointerEvent, type ReactNode, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "../lib/utils";
import type { SplitDirection } from "../workspaceTabsStore";
import { spotAt, TabDropMark } from "./TabDropSpot";

/** Past this share of the workspace, a dragged tab is over that side. */
const EDGE = 2 / 3;

function edgeAt(bounds: DOMRect, x: number, y: number, downOnly: boolean): SplitDirection | null {
  if (downOnly) return y > bounds.top + bounds.height / 2 ? "down" : null;
  const right = (x - bounds.left) / bounds.width - EDGE;
  const down = (y - bounds.top) / bounds.height - EDGE;
  if (right < 0 && down < 0) return null;
  return right >= down ? "right" : "down";
}

/**
 * Covers the workspace while a chat's tab is dragged, and marks the side it would split to. It lies
 * on the page's body because a browser page is drawn there too, and would swallow the pointer.
 */
export function SplitDropArea({
  bounds,
  downOnly = false,
  onEdge,
}: {
  readonly bounds: DOMRect;
  readonly downOnly?: boolean;
  readonly onEdge: (direction: SplitDirection | null) => void;
}) {
  const [edge, setEdge] = useState<SplitDirection | null>(null);
  const change = (next: SplitDirection | null) => {
    setEdge(next);
    onEdge(next);
  };
  const onPointerMove = (event: PointerEvent) =>
    change(edgeAt(bounds, event.clientX, event.clientY, downOnly));
  return (
    <DropCover
      data-split-drop={edge ?? ""}
      bounds={bounds}
      onPointerMove={onPointerMove}
      onPointerLeave={() => change(null)}
    >
      {edge === null ? null : (
        <DropMark
          className={edge === "right" ? "inset-y-1 right-1 left-1/2" : "inset-x-1 top-1/2 bottom-1"}
        >
          {edge === "right" ? <T>Split right</T> : <T>Split down</T>}
        </DropMark>
      )}
    </DropCover>
  );
}

/** Where a dragged tab goes on the other side: before a tab of its strip, or last for null. */
export interface SideDrop {
  readonly beforeId: string | null;
}

/** Covers the other side of a split while a tab is dragged, and marks where the tab would go. */
export function SideDropArea({
  strip,
  bounds,
  label,
  onDrop,
}: {
  /** The other side's tabs, at the top of that side. */
  readonly strip: HTMLElement;
  readonly bounds?: DOMRect;
  readonly label?: ReactNode;
  readonly onDrop: (drop: SideDrop | null) => void;
}) {
  const [point, setPoint] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const spot = point === null ? null : spotAt(strip, point);
  const change = (next: typeof point) => {
    setPoint(next);
    onDrop(next === null ? null : { beforeId: spotAt(strip, next)?.beforeId ?? null });
  };
  return (
    <DropCover
      data-side-drop=""
      bounds={bounds ?? strip.parentElement!.getBoundingClientRect()}
      onPointerMove={(event) => change({ x: event.clientX, y: event.clientY })}
      onPointerLeave={() => change(null)}
    >
      <div className="relative" style={{ height: strip.offsetHeight }}>
        {spot === null ? null : <TabDropMark left={spot.left} />}
      </div>
      {point === null || spot !== null ? null : (
        <DropMark className="inset-1">{label ?? <T>Move to this side</T>}</DropMark>
      )}
    </DropCover>
  );
}

function DropCover({
  bounds,
  ...props
}: Omit<ComponentProps<"div">, "className" | "style"> & { readonly bounds: DOMRect }) {
  return createPortal(
    <div
      {...props}
      data-tab-drop-cover=""
      style={{ left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height }}
      className="fixed z-100 cursor-grabbing [-webkit-app-region:no-drag]"
    />,
    document.body,
  );
}

function DropMark({
  className,
  children,
}: {
  readonly className: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "absolute flex items-center justify-center rounded-lg border-2 border-primary/60 bg-primary/10",
        className,
      )}
    >
      <span className="rounded-md bg-popover px-2.5 py-1 text-sm text-popover-foreground shadow-md">
        {children}
      </span>
    </div>
  );
}
