import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { threadKey as shellThreadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem, LocalApi } from "@t3tools/contracts/ipc";
import { msg } from "gt-react";

import type { MessageResolver } from "../i18n/messages";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentThreadShells } from "../state/threads";
import { MAX_PANES, panesOf, type SplitEdge } from "../workspaceLayout";
import {
  leavePanelTab,
  paneTabs,
  revealTab,
  shownTab,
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
        ...(onScreen === null ||
        panesOf(useWorkspaceTabsStore.getState().layout).length >= MAX_PANES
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
 * Puts a chat in a new pane on an edge of `at`, which goes on with the chat used there before it.
 * Without one it asks for the chat to put there, and returns false.
 */
export function splitWorkspaceChat(
  { threadKey, title }: { readonly threadKey: string; readonly title: string },
  edge: SplitEdge,
  at = useWorkspaceTabsStore.getState().usedPane,
): boolean {
  const { tabs, recentIds, openSplit } = useWorkspaceTabsStore.getState();
  const from = tabs.find((tab) => tab.threadKey === threadKey)?.pane;
  const hidden = appAtomRegistry.get(environmentThreadShells.hiddenThreadKeysAtom);
  const stays = (pane: number) => {
    const others = paneTabs(tabs, pane).filter((tab) => {
      const ref = parseScopedThreadKey(tab.threadKey);
      return tab.threadKey !== threadKey && ref !== null && !hidden.has(shellThreadKey(ref));
    });
    return shownTab({ tabs: others, recentIds }, pane);
  };
  const left = stays(at);
  if (left === undefined) {
    useWorkspaceTabsStore.setState({ picking: { pane: at, edge } });
    return false;
  }
  const leftBehind = from === undefined || from === at ? undefined : stays(from);
  leavePanelTab(threadKey);
  revealTab(left);
  if (leftBehind) revealTab(leftBehind);
  openSplit({ threadKey, title }, edge, at);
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
