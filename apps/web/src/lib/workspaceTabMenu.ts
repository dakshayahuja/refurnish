import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ContextMenuItem, LocalApi, ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";

import type { MessageResolver } from "../i18n/messages";
import { useWorkspaceTabsStore } from "../workspaceTabsStore";

type WorkspaceMenuId = "workspace:open" | "workspace:tab" | "workspace:right" | "workspace:down";

/**
 * Shows a thread's menu with an Open submenu at the top of its second group. `onScreen` is the chat
 * in the main view, null without one, and undefined on a phone-sized window, which has no tabs.
 * The menu's own pop-out item moves into the submenu.
 */
export function showWithWorkspaceItems(
  api: LocalApi,
  onScreen: string | null | undefined,
  resolve: MessageResolver,
) {
  return <Id extends string>(
    items: ReadonlyArray<ContextMenuItem<Id>>,
    ...place: Tail<Parameters<LocalApi["contextMenu"]["show"]>>
  ) => {
    if (onScreen === undefined) return api.contextMenu.show<Id | WorkspaceMenuId>(items, ...place);
    const popout = items.find((item) => item.id === "popout");
    const open: ContextMenuItem<Id | WorkspaceMenuId> = {
      id: "workspace:open",
      label: resolve(msg({ context: "submenu, where to open the chat" })`Open`),
      icon: "square-arrow-out-up-right",
      separatorBefore: true,
      children: [
        { id: "workspace:tab", label: resolve(msg("New tab")), icon: "message-square-plus" },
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
        ...(popout ? [{ ...popout, separatorBefore: false }] : []),
      ],
    };
    const secondGroup = items.findIndex((item) => item.separatorBefore);
    const at = secondGroup === -1 ? items.length : secondGroup;
    return api.contextMenu.show<Id | WorkspaceMenuId>(
      [
        ...items.slice(0, at),
        open,
        ...items
          .slice(at)
          .filter((item) => item !== popout)
          .map((item, index) => (index === 0 ? { ...item, separatorBefore: false } : item)),
      ],
      ...place,
    );
  };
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
