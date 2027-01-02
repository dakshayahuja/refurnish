import { T } from "gt-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "../lib/utils";
import type { SplitEdge } from "../workspaceLayout";
import { spotAt, TabDropMark } from "./TabDropSpot";

/** This close to an edge of a pane, as a share of its size, a dragged tab splits it there. */
const EDGE = 0.3;
const EDGE_MARKS: Record<SplitEdge, string> = {
  right: "inset-y-1 right-1 left-1/2",
  left: "inset-y-1 right-1/2 left-1",
  down: "inset-x-1 top-1/2 bottom-1",
  up: "inset-x-1 top-1 bottom-1/2",
};

function edgeAt(bounds: DOMRect, { x, y }: Point): SplitEdge | null {
  const left = (x - bounds.left) / bounds.width;
  const up = (y - bounds.top) / bounds.height;
  const edges = { right: 1 - left, down: 1 - up, left, up };
  const nearest = (Object.keys(edges) as SplitEdge[]).reduce((best, edge) =>
    edges[edge] < edges[best] ? edge : best,
  );
  return edges[nearest] < EDGE ? nearest : null;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A pane that can take the dragged tab. */
export interface PaneDropTarget {
  readonly pane: number;
  readonly bounds: DOMRect;
  /** Its tabs, or null for the pane the tab is in, whose own strip sorts them. */
  readonly strip: HTMLElement | null;
  readonly canSplit: boolean;
}

/** Where a tab goes: on an edge of a pane, or among its tabs, last for null. */
export type PaneDrop =
  | { readonly pane: number; readonly edge: SplitEdge }
  | { readonly pane: number; readonly beforeId: string | null };

function paneDropAt({ pane, bounds, strip, canSplit }: PaneDropTarget, point: Point) {
  const spot = strip === null ? null : spotAt(strip, point);
  if (spot !== null) return { drop: { pane, beforeId: spot.beforeId }, left: spot.left };
  const edge = canSplit ? edgeAt(bounds, point) : null;
  if (edge !== null) return { drop: { pane, edge } };
  return strip === null ? null : { drop: { pane, beforeId: null } };
}

/**
 * Covers a pane while a tab is dragged, and marks where the tab would go. It lies on the page's body
 * because a browser page is drawn there too, and would swallow the pointer.
 */
export function PaneDropArea({
  target,
  onDrop,
}: {
  readonly target: PaneDropTarget;
  readonly onDrop: (drop: PaneDrop | null) => void;
}) {
  const [point, setPoint] = useState<Point | null>(null);
  const at = point === null ? null : paneDropAt(target, point);
  const edge = at !== null && "edge" in at.drop ? at.drop.edge : null;
  const change = (next: Point | null) => {
    setPoint(next);
    onDrop(next === null ? null : (paneDropAt(target, next)?.drop ?? null));
  };
  return (
    <DropCover
      data-pane-drop={target.pane}
      data-edge={edge ?? undefined}
      bounds={target.bounds}
      onPointerMove={(event) => change({ x: event.clientX, y: event.clientY })}
      onPointerLeave={() => change(null)}
    >
      {at === null ? null : at.left !== undefined ? (
        <div className="relative" style={{ height: target.strip!.offsetHeight }}>
          <TabDropMark left={at.left} />
        </div>
      ) : (
        <DropMark className={edge === null ? "inset-1" : EDGE_MARKS[edge]}>
          {edge === null ? (
            <T>Move here</T>
          ) : edge === "right" ? (
            <T>Split right</T>
          ) : edge === "down" ? (
            <T>Split down</T>
          ) : edge === "left" ? (
            <T>Split left</T>
          ) : (
            <T>Split up</T>
          )}
        </DropMark>
      )}
    </DropCover>
  );
}

/** Covers a side panel while one of its tabs is dragged, and marks the lower half it would open. */
export function SplitDropArea({
  bounds,
  onDown,
}: {
  readonly bounds: DOMRect;
  readonly onDown: (isDown: boolean) => void;
}) {
  const [isDown, setIsDown] = useState(false);
  const change = (next: boolean) => {
    setIsDown(next);
    onDown(next);
  };
  return (
    <DropCover
      data-split-drop={isDown ? "down" : ""}
      bounds={bounds}
      onPointerMove={({ clientY }) => change(clientY > bounds.top + bounds.height / 2)}
      onPointerLeave={() => change(false)}
    >
      {isDown ? (
        <DropMark className={EDGE_MARKS.down}>
          <T>Split down</T>
        </DropMark>
      ) : null}
    </DropCover>
  );
}

/** Where a dragged tab goes in the other half: before a tab of its strip, or last for null. */
export interface SideDrop {
  readonly beforeId: string | null;
}

/** Covers the other half of a side panel while a tab is dragged, and marks where the tab would go. */
export function SideDropArea({
  strip,
  bounds,
  label,
  onDrop,
}: {
  /** The other half's tabs, at its top. */
  readonly strip: HTMLElement;
  readonly bounds: DOMRect;
  readonly label: ReactNode;
  readonly onDrop: (drop: SideDrop | null) => void;
}) {
  const [point, setPoint] = useState<Point | null>(null);
  const spot = point === null ? null : spotAt(strip, point);
  const change = (next: Point | null) => {
    setPoint(next);
    onDrop(next === null ? null : { beforeId: spotAt(strip, next)?.beforeId ?? null });
  };
  return (
    <DropCover
      data-side-drop=""
      bounds={bounds}
      onPointerMove={(event) => change({ x: event.clientX, y: event.clientY })}
      onPointerLeave={() => change(null)}
    >
      <div className="relative" style={{ height: strip.offsetHeight }}>
        {spot === null ? null : <TabDropMark left={spot.left} />}
      </div>
      {point === null || spot !== null ? null : <DropMark className="inset-1">{label}</DropMark>}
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
