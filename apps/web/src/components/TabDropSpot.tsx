import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts";

import { readThreadShell } from "../state/entities";
import { useWorkspaceTabsStore } from "../workspaceTabsStore";
import { useThreadContextDragGhost, useThreadContextDrop } from "./chat/threadContextDrag";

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
 * Takes chats dragged out of the sidebar as tabs, the way the composer takes them as context, and
 * marks where they would go.
 */
export function TabDropSpot({
  second,
  strip,
  environmentId,
}: {
  readonly second: boolean;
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
      addChatTab({ threadKey: scopedThreadKey(ref), title }, { second, beforeId });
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
