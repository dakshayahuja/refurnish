import { T } from "gt-react";
import { type PointerEvent, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "../lib/utils";
import type { SplitDirection } from "../workspaceTabsStore";

/** Past this share of the workspace, a dragged tab is over that side. */
const EDGE = 2 / 3;

function edgeAt(bounds: DOMRect, x: number, y: number): SplitDirection | null {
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
  onEdge,
}: {
  readonly bounds: DOMRect;
  readonly onEdge: (direction: SplitDirection | null) => void;
}) {
  const [edge, setEdge] = useState<SplitDirection | null>(null);
  const change = (next: SplitDirection | null) => {
    setEdge(next);
    onEdge(next);
  };
  const onPointerMove = (event: PointerEvent) =>
    change(edgeAt(bounds, event.clientX, event.clientY));
  return createPortal(
    <div
      data-split-drop={edge ?? ""}
      onPointerMove={onPointerMove}
      onPointerLeave={() => change(null)}
      style={{ left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height }}
      className="fixed z-100 [-webkit-app-region:no-drag]"
    >
      {edge === null ? null : (
        <div
          className={cn(
            "absolute flex items-center justify-center rounded-lg border-2 border-primary/60 bg-primary/10",
            edge === "right" ? "inset-y-1 right-1 left-1/2" : "inset-x-1 top-1/2 bottom-1",
          )}
        >
          <span className="rounded-md bg-popover px-2.5 py-1 text-sm text-popover-foreground shadow-md">
            {edge === "right" ? <T>Split right</T> : <T>Split down</T>}
          </span>
        </div>
      )}
    </div>,
    document.body,
  );
}
