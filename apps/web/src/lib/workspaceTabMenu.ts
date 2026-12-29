import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ContextMenuItem, LocalApi, ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";

import { useWorkspaceTabsStore } from "../workspaceTabsStore";

type WorkspaceMenuId = "workspace:tab" | "workspace:right" | "workspace:down";

/**
 * Shows a thread's menu with the tab and split items on top. `onScreen` is the chat in the main
 * view, null without one, and undefined on a phone-sized window, which has no tabs.
 */
export function showWithWorkspaceItems(
  api: LocalApi,
  onScreen: string | null | undefined,
  resolve: (message: string) => string,
) {
  const workspaceItems: ContextMenuItem<WorkspaceMenuId>[] =
    onScreen === undefined
      ? []
      : [
          {
            id: "workspace:tab",
            label: resolve(msg("Open in new tab")),
            icon: "message-square-plus",
          },
          ...(onScreen === null
            ? []
            : [
                {
                  id: "workspace:right" as const,
                  label: resolve(msg("Split right")),
                  icon: "split-right",
                },
                {
                  id: "workspace:down" as const,
                  label: resolve(msg("Split down")),
                  icon: "split-down",
                },
              ]),
        ];
  return <Id extends string>(
    items: ReadonlyArray<ContextMenuItem<Id>>,
    ...place: Tail<Parameters<LocalApi["contextMenu"]["show"]>>
  ) =>
    api.contextMenu.show<Id | WorkspaceMenuId>(
      [
        ...workspaceItems,
        ...items.map((item, index) =>
          index === 0 && workspaceItems.length > 0 ? { ...item, separatorBefore: true } : item,
        ),
      ],
      ...place,
    );
}

type Tail<List extends readonly unknown[]> = List extends readonly [unknown, ...infer Rest]
  ? Rest
  : never;

/** Runs one of those items. False for an item of the thread's own menu. */
export function runWorkspaceItem(
  id: string,
  threadRef: ScopedThreadRef,
  title: string,
  onScreen: string | null,
): id is WorkspaceMenuId {
  if (!id.startsWith("workspace:")) return false;
  const threadKey = scopedThreadKey(threadRef);
  const store = useWorkspaceTabsStore.getState();
  if (id === "workspace:tab") {
    store.addChatTab({ threadKey, title });
    return true;
  }
  const direction = id === "workspace:down" ? "down" : "right";
  // The chat on screen needs a second one to split with, so it asks which.
  if (threadKey === onScreen) useWorkspaceTabsStore.setState({ picking: direction });
  else store.openSplit({ threadKey, title }, direction);
  return true;
}
