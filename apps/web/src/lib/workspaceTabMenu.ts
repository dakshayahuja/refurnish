import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { threadKey as shellThreadKey } from "@t3tools/client-runtime/state/entities";
import type { ContextMenuItem, LocalApi, ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";

import type { MessageResolver } from "../i18n/messages";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentThreadShells } from "../state/threads";
import {
  leavePanelTab,
  revealTab,
  shownTab,
  type SplitDirection,
  useWorkspaceTabsStore,
} from "../workspaceTabsStore";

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

/**
 * Puts a chat on the second side, and leaves the chat used before it on the first. Without one it
 * asks for the second chat, and returns false.
 */
export function splitWorkspaceChat(
  { threadKey, title }: { readonly threadKey: string; readonly title: string },
  direction: SplitDirection,
): boolean {
  const { tabs, recentIds, openSplit } = useWorkspaceTabsStore.getState();
  const hidden = appAtomRegistry.get(environmentThreadShells.hiddenThreadKeysAtom);
  const stays = tabs.filter((tab) => {
    const ref = parseScopedThreadKey(tab.threadKey);
    return tab.threadKey !== threadKey && ref !== null && !hidden.has(shellThreadKey(ref));
  });
  const left = shownTab({ tabs: stays, recentIds }, false);
  if (left === undefined) {
    useWorkspaceTabsStore.setState({ picking: direction });
    return false;
  }
  leavePanelTab(threadKey);
  revealTab(left);
  openSplit({ threadKey, title }, direction);
  return true;
}

/**
 * Runs one of those items. `onShow` opens the chat, which then has the keys. False for an item of
 * the thread's own menu.
 */
export function runWorkspaceItem(
  id: string,
  threadRef: ScopedThreadRef,
  title: string,
  onShow: () => void,
): id is WorkspaceMenuId {
  if (!id.startsWith("workspace:")) return false;
  const threadKey = scopedThreadKey(threadRef);
  if (id === "workspace:tab") {
    useWorkspaceTabsStore.getState().addChatTab({ threadKey, title });
  } else if (splitWorkspaceChat({ threadKey, title }, id === "workspace:down" ? "down" : "right")) {
    onShow();
  }
  return true;
}
