import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type RefObject, useEffect, useState } from "react";

import { readThreadShell } from "../state/entities";
import { useWorkspaceTabsStore } from "../workspaceTabsStore";
import { useThreadContextDragGhost, useThreadContextDrop } from "./chat/threadContextDrag";

/** The tab trails the pointer by a frame, so a little past it is still on it. */
const PAST_TAB = 12;

/** The place between two tabs under the pointer, or null when it is not over the strip. */
export function spotAt(strip: HTMLElement, { x, y }: { readonly x: number; readonly y: number }) {
  const bounds = strip.getBoundingClientRect();
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
  const tabs = [
    ...strip.querySelectorAll<HTMLElement>("[data-workspace-tab], [data-panel-tab]"),
  ].map((tab) => ({
    id: (tab.dataset.workspaceTab ?? tab.dataset.panelTab)!,
    rect: tab.getBoundingClientRect(),
  }));
  const next = tabs.find(({ rect }) => x < rect.left + rect.width / 2);
  const scroller = strip.querySelector('[data-slot="scroll-area-viewport"]');
  const end = scroller?.getBoundingClientRect().right ?? bounds.right;
  const line = next ? next.rect.left - 3 : Math.min((tabs.at(-1)?.rect.right ?? 0) + 1, end);
  return { beforeId: next?.id ?? null, left: line - bounds.left };
}

/**
 * Where the pointer is once a dragged tab cannot follow it. A tab only slides along its own row, so
 * without a sign past the row it looks as if it cannot leave.
 */
export function useTabDragPoint(tab: RefObject<HTMLElement | null>, isDragging: boolean) {
  const [point, setPoint] = useState<{ readonly x: number; readonly y: number } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the pointer over the whole window while a tab is dragged
  useEffect(() => {
    if (!isDragging) return;
    const follow = ({ clientX: x, clientY: y }: PointerEvent) => {
      const rect = tab.current?.getBoundingClientRect();
      const isPast =
        rect !== undefined &&
        (y < rect.top - PAST_TAB ||
          y > rect.bottom + PAST_TAB ||
          x < rect.left - PAST_TAB ||
          x > rect.right + PAST_TAB);
      // Without a cover there is nowhere else to let go.
      setPoint(isPast && document.querySelector("[data-tab-drop-cover]") ? { x, y } : null);
    };
    window.addEventListener("pointermove", follow);
    return () => {
      window.removeEventListener("pointermove", follow);
      setPoint(null);
    };
  }, [isDragging, tab]);
  return point;
}

/**
 * Takes chats dragged out of the sidebar as tabs, the way the composer takes them as context, and
 * marks where they would go.
 */
export function TabDropSpot({
  pane,
  strip,
  environmentId,
}: {
  readonly pane: number;
  readonly strip: HTMLElement | null;
  readonly environmentId: EnvironmentId;
}) {
  const target = { current: strip };
  const ghost = useThreadContextDragGhost();
  const spot = strip === null || ghost === null ? null : spotAt(strip, ghost);
  useThreadContextDrop(target, environmentId, "workspace-tabs", (refs) => {
    const { addChatTab } = useWorkspaceTabsStore.getState();
    for (const { environmentId, threadId } of refs) {
      const ref = scopeThreadRef(environmentId, threadId);
      const title = readThreadShell(ref)?.title ?? "";
      const beforeId = spot?.beforeId ?? null;
      addChatTab({ threadKey: scopedThreadKey(ref), title }, { pane, beforeId });
    }
  });
  if (spot === null) return null;
  return <TabDropMark left={spot.left} />;
}

export function TabDropMark({ left }: { readonly left: number }) {
  return (
    <div
      data-tab-drop-spot=""
      style={{ left }}
      className="pointer-events-none absolute bottom-1 h-7 w-0.5 rounded-full bg-primary"
    />
  );
}
