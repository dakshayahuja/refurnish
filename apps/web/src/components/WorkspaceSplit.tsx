import { useGT } from "gt-react";
import { type KeyboardEvent, type PointerEvent, useRef } from "react";

import { cn } from "../lib/utils";
import {
  clampSplitSize,
  MIN_SPLIT_SIZE,
  type PaneRect,
  placeLayout,
  type SplitDivider,
  withDivider,
  type WorkspaceLayout,
} from "../workspaceLayout";

/** Panes are placed in the workspace instead of nested, so a chat survives every change around it. */
export const paneStyle = ({ x, y, width, height }: PaneRect) => ({
  left: `${x}%`,
  top: `${y}%`,
  width: `${width}%`,
  height: `${height}%`,
});

const dividerKey = ({ path, index }: SplitDivider) => [...path, index].join(".");

/** The lines between the panes. */
export function PaneDividers({
  layout,
  onResize,
}: {
  readonly layout: WorkspaceLayout;
  readonly onResize: (divider: SplitDivider, size: number | null) => void;
}) {
  return placeLayout(layout).dividers.map((divider) => (
    <PaneDivider
      key={dividerKey(divider)}
      divider={divider}
      layout={layout}
      onResize={(size) => onResize(divider, size)}
    />
  ));
}

function PaneDivider({
  divider,
  layout,
  onResize,
}: {
  readonly divider: SplitDivider;
  readonly layout: WorkspaceLayout;
  readonly onResize: (size: number | null) => void;
}) {
  const gt = useGT();
  const { direction, pair, size } = divider;
  const sideBySide = direction === "right";
  // The drag places the panes itself; the store, which is saved, takes the size on release.
  const dragged = useRef<number | null>(null);
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const workspace = event.currentTarget.parentElement!;
    const area = workspace.getBoundingClientRect();
    const at = sideBySide
      ? (((event.clientX - area.left) / area.width) * 100 - pair.x) / pair.width
      : (((event.clientY - area.top) / area.height) * 100 - pair.y) / pair.height;
    dragged.current = clampSplitSize(at * 100);
    const { panes, dividers } = placeLayout(withDivider(layout, divider, dragged.current));
    for (const element of workspace.children) {
      if (!(element instanceof HTMLElement)) continue;
      const { workspacePane, paneDivider } = element.dataset;
      const rect =
        workspacePane === undefined
          ? dividers.find((entry) => dividerKey(entry) === paneDivider)?.rect
          : panes.get(Number(workspacePane));
      if (rect) Object.assign(element.style, paneStyle(rect));
    }
  };
  const onRelease = () => {
    if (dragged.current !== null) onResize(dragged.current);
    dragged.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -5, ArrowUp: -5, ArrowRight: 5, ArrowDown: 5 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    onResize(clampSplitSize(size + step));
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={gt`Resize the chats`}
      aria-orientation={sideBySide ? "vertical" : "horizontal"}
      aria-valuenow={Math.round(size)}
      aria-valuemin={MIN_SPLIT_SIZE}
      aria-valuemax={100 - MIN_SPLIT_SIZE}
      data-pane-divider={dividerKey(divider)}
      style={paneStyle(divider.rect)}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onRelease}
      onDoubleClick={() => onResize(null)}
      onKeyDown={onKeyDown}
      className={cn(
        HANDLE_CLASS,
        sideBySide ? "min-w-1 cursor-col-resize" : "min-h-1 cursor-row-resize",
      )}
    />
  );
}

const HANDLE_CLASS =
  "absolute z-60 touch-none [-webkit-app-region:no-drag] outline-none select-none hover:bg-border focus-visible:bg-ring active:bg-ring";

/** On the pane's own edge: over the first side's header it would drag the window instead. */
export function SplitHandle({
  size,
  sideBySide,
  label,
  onResize,
}: {
  readonly size: number;
  readonly sideBySide: boolean;
  readonly label: string;
  readonly onResize: (size: number) => void;
}) {
  // The drag sizes the pane itself; the store, which is saved, takes the size on release.
  const dragged = useRef<number | null>(null);
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const pane = event.currentTarget.parentElement!;
    const area = pane.parentElement!.getBoundingClientRect();
    dragged.current = clampSplitSize(
      sideBySide
        ? ((area.right - event.clientX) / area.width) * 100
        : ((area.bottom - event.clientY) / area.height) * 100,
    );
    pane.style.flexBasis = `${dragged.current}%`;
  };
  const onRelease = () => {
    if (dragged.current !== null) onResize(dragged.current);
    dragged.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: 5, ArrowUp: 5, ArrowRight: -5, ArrowDown: -5 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    onResize(clampSplitSize(size + step));
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={sideBySide ? "vertical" : "horizontal"}
      aria-valuenow={Math.round(size)}
      aria-valuemin={MIN_SPLIT_SIZE}
      aria-valuemax={100 - MIN_SPLIT_SIZE}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onRelease}
      onDoubleClick={() => onResize(50)}
      onKeyDown={onKeyDown}
      className={cn(
        HANDLE_CLASS,
        sideBySide
          ? "inset-y-0 start-0 w-1 cursor-col-resize"
          : "inset-x-0 top-0 h-1 cursor-row-resize",
      )}
    />
  );
}
