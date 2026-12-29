import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { useClosedViewStore } from "./closedViewStore";
import { createMemoryStorage, resolveStorage } from "./lib/storage";
import {
  selectThreadRightPanelState,
  type ThreadRightPanelState,
  useRightPanelStore,
} from "./rightPanelStore";

/** Past this many chats that are not pinned, the one not used for longest gives up its tab. */
export const MAX_CHAT_TABS = 12;
const MAX_CLOSED_CHATS = 20;

export type WorkspaceTab =
  | {
      readonly id: string;
      readonly kind: "chat";
      readonly threadKey: string;
      /** Not sent yet, so it leaves with its draft instead of naming a thread. */
      readonly draft: boolean;
      /** Shown while the thread's own title is not loaded. */
      readonly title: string;
      /** Pinned tabs come first and close only one at a time. */
      readonly pinned?: boolean;
      /** Opened to look at, so the next chat opened takes its place. There is only one. */
      readonly preview?: boolean;
      /**
       * Seen open while its thread was not settled, so settling closes it. A thread opened when it
       * was settled already keeps its tab.
       */
      readonly closesOnSettle?: boolean;
    }
  | {
      readonly id: string;
      readonly kind: "panel";
      readonly threadKey: string;
      readonly surfaceId: string;
    };

type ChatTab = Extract<WorkspaceTab, { kind: "chat" }>;

/** A chat tab the user closed, for "Reopen Closed Tab". */
interface ClosedChat {
  readonly tab: ChatTab;
  readonly index: number;
  /** The panel tab closed last by then: any newer one reopens before this chat. */
  readonly after: string | null;
}

/** A thread's panel tab filling the workspace, and the panel to put back when it stops. */
interface PanelView {
  readonly threadKey: string;
  readonly surfaceId: string;
  readonly restore: {
    readonly isOpen: boolean;
    readonly maximized: boolean;
    readonly surfaceId: string | null;
  };
}

export type SplitDirection = "right" | "down";

/** A second chat beside the one the route shows. */
export interface WorkspaceSplit {
  readonly threadKey: string;
  readonly direction: SplitDirection;
  /** The second chat's share of the workspace, in percent. */
  readonly size: number;
}

export const MIN_SPLIT_SIZE = 25;
export const clampSplitSize = (size: number) =>
  Math.min(100 - MIN_SPLIT_SIZE, Math.max(MIN_SPLIT_SIZE, size));

interface WorkspaceTabsState {
  /** In strip order. */
  readonly tabs: readonly WorkspaceTab[];
  /** The latest last. */
  readonly closed: readonly ClosedChat[];
  /** Tab ids, the latest shown last. */
  readonly recentIds: readonly string[];
  readonly panelView: PanelView | null;
  readonly split: WorkspaceSplit | null;
  /** The chat the route shows. */
  readonly main: { readonly threadKey: string; readonly draft: boolean } | null;
  /** What the chat picker is open for. */
  readonly picking: "tab" | SplitDirection | null;
  /** A thread without a tab gets the preview tab. */
  readonly showChat: (chat: { threadKey: string; draft: boolean; title: string }) => void;
  /** Turns the preview tab into a lasting one. */
  readonly keepTab: (id: string) => void;
  /** Shows a thread as `showChat` does, and keeps its tab. */
  readonly keepChat: (chat: { threadKey: string; title: string }) => void;
  /**
   * Adds a tab without leaving the chat on screen. With `beforeId` it goes before that tab, or last
   * for null, also when the chat has a tab already.
   */
  readonly addChatTab: (
    chat: { threadKey: string; title: string },
    beforeId?: string | null,
  ) => void;
  readonly openSplit: (
    chat: { threadKey: string; title: string },
    direction: SplitDirection,
  ) => void;
  readonly changeSplit: (change: Partial<Pick<WorkspaceSplit, "direction" | "size">>) => void;
  readonly closeSplit: () => void;
  /** One chat is never on screen twice: the second chat becoming the main one trades places. */
  readonly showMain: (main: { threadKey: string; draft: boolean }) => void;
  readonly closeTabs: (ids: readonly string[]) => void;
  /** Closes chats the user chose to close, so they can be reopened. */
  readonly closeChats: (ids: readonly string[]) => void;
  readonly setClosesOnSettle: (id: string, closesOnSettle: boolean) => void;
  readonly togglePinned: (id: string) => void;
  /** Puts a tab where another one is; the tabs between them shift over. */
  readonly moveTab: (id: string, targetId: string) => void;
}

export const chatTabId = (threadKey: string) => `chat:${threadKey}`;
export const panelTabId = (threadKey: string, surfaceId: string) =>
  `panel:${threadKey}:${surfaceId}`;

const touched = (recentIds: readonly string[], id: string) =>
  recentIds.at(-1) === id ? recentIds : [...recentIds.filter((entry) => entry !== id), id];

const isPinned = (tab: WorkspaceTab) => tab.kind === "chat" && tab.pinned === true;
const pinnedFirst = (tabs: readonly WorkspaceTab[]) => [
  ...tabs.filter(isPinned),
  ...tabs.filter((tab) => !isPinned(tab)),
];

const withoutPreview = (tabs: readonly WorkspaceTab[], id: string) =>
  tabs.map((tab) =>
    tab.id === id && tab.kind === "chat" && tab.preview ? { ...tab, preview: false } : tab,
  );

/** `split` keeps its tab: it is on screen, however long ago it was opened. */
export function withChatTab(
  state: Pick<WorkspaceTabsState, "tabs" | "recentIds" | "split">,
  chat: { threadKey: string; draft: boolean; title: string },
  preview = false,
): Pick<WorkspaceTabsState, "tabs" | "recentIds"> {
  const id = chatTabId(chat.threadKey);
  const recentIds = touched(state.recentIds, id);
  const current = state.tabs.find((tab) => tab.id === id);
  if (current?.kind === "chat") {
    const same = current.draft === chat.draft && current.title === chat.title;
    return {
      tabs: same
        ? state.tabs
        : state.tabs.map((tab) => (tab === current ? { ...current, ...chat } : tab)),
      recentIds,
    };
  }
  if (preview) {
    const replaced = state.tabs.find((tab) => tab.kind === "chat" && tab.preview);
    const tab = { id, kind: "chat" as const, ...chat, preview };
    if (replaced !== undefined) {
      return {
        tabs: state.tabs.map((entry) => (entry === replaced ? tab : entry)),
        recentIds: recentIds.filter((entry) => entry !== replaced.id),
      };
    }
  }
  const tabs = [...state.tabs, { id, kind: "chat" as const, ...chat, preview }];
  const chats = tabs.filter((tab) => tab.kind === "chat" && !isPinned(tab));
  if (chats.length <= MAX_CHAT_TABS) return { tabs, recentIds };
  // More than one when tabs were unpinned.
  const dropped = chats
    .filter((tab) => tab.threadKey !== state.split?.threadKey)
    .toSorted((a, b) => recentIds.indexOf(a.id) - recentIds.indexOf(b.id))
    .slice(0, chats.length - MAX_CHAT_TABS);
  return {
    tabs: tabs.filter((tab) => !dropped.some((entry) => entry === tab)),
    recentIds: recentIds.filter((entry) => !dropped.some(({ id }) => id === entry)),
  };
}

/** The tab counts as used just before the one on screen, so it is not the first to be dropped. */
function withBackgroundChatTab(
  state: Pick<WorkspaceTabsState, "tabs" | "recentIds" | "split">,
  { threadKey, title }: { threadKey: string; title: string },
) {
  const shownId = state.recentIds.at(-1);
  const { tabs, recentIds } = withChatTab(state, { threadKey, title, draft: false });
  return {
    tabs: withoutPreview(tabs, chatTabId(threadKey)),
    recentIds: shownId === undefined ? recentIds : touched(recentIds, shownId),
  };
}

export function withMain(
  { main, split }: Pick<WorkspaceTabsState, "main" | "split">,
  next: { threadKey: string; draft: boolean },
): Pick<WorkspaceTabsState, "main" | "split"> {
  if (split?.threadKey !== next.threadKey) return { main: next, split };
  // The second chat cannot be an unsent one, so a draft that loses its place ends the split.
  const trades = main !== null && !main.draft && main.threadKey !== next.threadKey;
  return { main: next, split: trades ? { ...split, threadKey: main.threadKey } : null };
}

function restoredSplit(value: unknown): WorkspaceSplit | null {
  const split = value as Partial<WorkspaceSplit> | null;
  if (typeof split?.threadKey !== "string" || parseScopedThreadKey(split.threadKey) === null) {
    return null;
  }
  return {
    threadKey: split.threadKey,
    direction: split.direction === "down" ? "down" : "right",
    size: typeof split.size === "number" ? clampSplitSize(split.size) : 50,
  };
}

function restoredTab(value: unknown): WorkspaceTab[] {
  const tab = value as Partial<Record<string, unknown>> | null;
  if (typeof tab?.threadKey !== "string" || parseScopedThreadKey(tab.threadKey) === null) return [];
  const { threadKey } = tab;
  if (tab.kind === "chat") {
    return [
      {
        id: chatTabId(threadKey),
        kind: "chat",
        threadKey,
        draft: tab.draft === true,
        title: typeof tab.title === "string" ? tab.title : "",
        ...(tab.pinned === true && { pinned: true }),
        ...(tab.preview === true && { preview: true }),
        ...(tab.closesOnSettle === true && { closesOnSettle: true }),
      },
    ];
  }
  if (tab.kind !== "panel" || typeof tab.surfaceId !== "string") return [];
  const { surfaceId } = tab;
  return [{ id: panelTabId(threadKey, surfaceId), kind: "panel", threadKey, surfaceId }];
}

function restoredPanelView(value: unknown): PanelView | null {
  const view = value as Partial<PanelView> | null;
  if (typeof view?.threadKey !== "string" || typeof view.surfaceId !== "string") return null;
  return {
    threadKey: view.threadKey,
    surfaceId: view.surfaceId,
    restore: {
      isOpen: view.restore?.isOpen === true,
      maximized: view.restore?.maximized === true,
      surfaceId: typeof view.restore?.surfaceId === "string" ? view.restore.surfaceId : null,
    },
  };
}

export const useWorkspaceTabsStore = create<WorkspaceTabsState>()(
  persist(
    (set) => ({
      tabs: [],
      recentIds: [],
      panelView: null,
      split: null,
      main: null,
      picking: null,
      closed: [],
      // Unsent text could be lost sight of with its tab, so a new chat is no preview.
      showChat: (chat) => set((state) => withChatTab(state, chat, !chat.draft)),
      keepTab: (id) => set(({ tabs }) => ({ tabs: withoutPreview(tabs, id) })),
      keepChat: (chat) =>
        set((state) => {
          const { tabs, recentIds } = withChatTab(state, { ...chat, draft: false }, true);
          return { tabs: withoutPreview(tabs, chatTabId(chat.threadKey)), recentIds };
        }),
      addChatTab: (chat, beforeId) =>
        set((state) => {
          const next = withBackgroundChatTab(state, chat);
          const id = chatTabId(chat.threadKey);
          if (beforeId === undefined || beforeId === id) return next;
          const added = next.tabs.filter((tab) => tab.id === id);
          const others = next.tabs.filter((tab) => tab.id !== id);
          const index = others.findIndex((tab) => tab.id === beforeId);
          return {
            ...next,
            tabs: pinnedFirst(others.toSpliced(index === -1 ? others.length : index, 0, ...added)),
          };
        }),
      openSplit: (chat, direction) =>
        set((state) => ({
          ...withBackgroundChatTab(state, chat),
          split: { threadKey: chat.threadKey, direction, size: state.split?.size ?? 50 },
        })),
      changeSplit: (change) =>
        set(({ split }) =>
          split === null
            ? {}
            : { split: { ...split, ...change, size: clampSplitSize(change.size ?? split.size) } },
        ),
      closeSplit: () => set({ split: null }),
      showMain: (main) =>
        set((state) => {
          const next = withMain(state, main);
          // Both chats are on screen, so the one that moved over cannot be replaced.
          return next.split === null
            ? next
            : { ...next, tabs: withoutPreview(state.tabs, chatTabId(next.split.threadKey)) };
        }),
      closeTabs: (ids) =>
        set((state) => ({
          tabs: state.tabs.filter((tab) => !ids.includes(tab.id)),
          recentIds: state.recentIds.filter((id) => !ids.includes(id)),
        })),
      closeChats: (ids) =>
        set((state) => {
          let { tabs } = state;
          const closed = [...state.closed];
          const after = useClosedViewStore.getState().entries[0]?.id ?? null;
          for (const id of ids) {
            const index = tabs.findIndex((tab) => tab.id === id);
            const tab = tabs[index];
            if (tab?.kind !== "chat") continue;
            closed.push({ tab: { ...tab, closesOnSettle: false, preview: false }, index, after });
            tabs = tabs.toSpliced(index, 1);
          }
          return {
            tabs,
            closed: closed.slice(-MAX_CLOSED_CHATS),
            recentIds: state.recentIds.filter((id) => !ids.includes(id)),
          };
        }),
      setClosesOnSettle: (id, closesOnSettle) =>
        set(({ tabs }) => ({
          tabs: tabs.map((tab) =>
            tab.id === id && tab.kind === "chat" ? { ...tab, closesOnSettle } : tab,
          ),
        })),
      togglePinned: (id) =>
        set(({ tabs }) => ({
          tabs: pinnedFirst(
            tabs.map((tab) =>
              tab.id === id && tab.kind === "chat"
                ? { ...tab, pinned: !isPinned(tab), preview: false }
                : tab,
            ),
          ),
        })),
      moveTab: (id, targetId) =>
        set(({ tabs }) => {
          const moving = tabs.find((tab) => tab.id === id);
          const to = tabs.findIndex((tab) => tab.id === targetId);
          if (moving === undefined || to === -1 || id === targetId) return {};
          const moved = tabs.filter((tab) => tab !== moving).toSpliced(to, 0, moving);
          return { tabs: withoutPreview(pinnedFirst(moved), id) };
        }),
    }),
    {
      name: "classic:workspace-tabs",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window === "undefined" ? createMemoryStorage() : window.localStorage),
      ),
      partialize: ({ tabs, recentIds, panelView, split }) => ({
        tabs,
        recentIds,
        panelView,
        split,
      }),
      merge: (stored, current) => {
        const saved = stored as Partial<Record<keyof WorkspaceTabsState, unknown>> | undefined;
        const tabs = Array.isArray(saved?.tabs) ? saved.tabs.flatMap(restoredTab) : [];
        return {
          ...current,
          tabs: pinnedFirst([...new Map(tabs.map((tab) => [tab.id, tab])).values()]),
          recentIds: Array.isArray(saved?.recentIds)
            ? saved.recentIds.filter((id): id is string => typeof id === "string")
            : [],
          panelView: restoredPanelView(saved?.panelView),
          split: restoredSplit(saved?.split),
        };
      },
    },
  ),
);

/** The surface filling `panel`'s thread, when the user opened it as a workspace tab. */
export function shownPanelTab(
  view: PanelView | null,
  threadKey: string,
  panel: ThreadRightPanelState,
): string | null {
  return view?.threadKey === threadKey &&
    panel.isOpen &&
    panel.maximized === true &&
    panel.activeSurfaceId === view.surfaceId
    ? view.surfaceId
    : null;
}

const panelOf = (ref: ScopedThreadRef) =>
  selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref);

/**
 * Puts the panel back as it was before one of its tabs filled the workspace. With `threadKey`,
 * only in that thread.
 */
export function leavePanelTab(threadKey?: string) {
  const view = useWorkspaceTabsStore.getState().panelView;
  if (view === null || (threadKey !== undefined && view.threadKey !== threadKey)) return;
  useWorkspaceTabsStore.setState({ panelView: null });
  const ref = parseScopedThreadKey(view.threadKey);
  if (ref === null) return;
  const panel = panelOf(ref);
  // The user already gave the panel its normal size.
  if (panel.maximized !== true) return;
  const store = useRightPanelStore.getState();
  store.setMaximized(ref, view.restore.maximized);
  if (!panel.isOpen) return;
  const { surfaceId } = view.restore;
  if (view.restore.isOpen && panel.surfaces.some((surface) => surface.id === surfaceId)) {
    store.activateSurface(ref, surfaceId!);
  } else {
    store.close(ref);
  }
}

/** Fills the workspace with one of the thread's panel tabs. `open` adds it to the panel first. */
export function enterPanelTab(ref: ScopedThreadRef, surfaceId: string, open?: () => void) {
  const threadKey = scopedThreadKey(ref);
  leavePanelTab();
  const before = panelOf(ref);
  open?.();
  const store = useRightPanelStore.getState();
  store.activateSurface(ref, surfaceId);
  store.setMaximized(ref, true);
  const id = panelTabId(threadKey, surfaceId);
  useWorkspaceTabsStore.setState((state) => ({
    tabs: state.tabs.some((tab) => tab.id === id)
      ? state.tabs
      : [...state.tabs, { id, kind: "panel", threadKey, surfaceId }],
    recentIds: touched(state.recentIds, id),
    panelView: {
      threadKey,
      surfaceId,
      restore: {
        isOpen: before.isOpen,
        maximized: before.maximized === true,
        surfaceId: before.activeSurfaceId,
      },
    },
  }));
}

/**
 * The user sent something to this thread or answered its request, so its tab lasts. A side chat or
 * a subagent has no tab of its own: then it was done from the chat on screen.
 */
export function keepUsedChat(ref: ScopedThreadRef) {
  const { tabs, main, keepTab } = useWorkspaceTabsStore.getState();
  const id = chatTabId(scopedThreadKey(ref));
  if (tabs.some((tab) => tab.id === id)) keepTab(id);
  else if (main !== null) keepTab(chatTabId(main.threadKey));
}

/** For a thread that is gone. */
export function closeChatTab(ref: ScopedThreadRef) {
  const id = chatTabId(scopedThreadKey(ref));
  useWorkspaceTabsStore.getState().closeTabs([id]);
  useWorkspaceTabsStore.setState(({ closed }) => ({
    closed: closed.filter(({ tab }) => tab.id !== id),
  }));
}

/**
 * Puts back the chat tab closed last that is not open again and `exists`. Null without one, or when
 * a panel tab was closed after it.
 */
export function takeClosedChat(exists: (tab: ChatTab) => boolean): ChatTab | null {
  const { tabs, closed } = useWorkspaceTabsStore.getState();
  const left = closed.filter(
    ({ tab }) => !tabs.some((entry) => entry.id === tab.id) && exists(tab),
  );
  const last = left.at(-1);
  const views = useClosedViewStore.getState().entries;
  const viewIsNewer =
    last !== undefined &&
    (last.after === null ? views.length > 0 : views.findIndex(({ id }) => id === last.after) > 0);
  if (last === undefined || viewIsNewer) {
    useWorkspaceTabsStore.setState({ closed: left });
    return null;
  }
  useWorkspaceTabsStore.setState({
    closed: left.slice(0, -1),
    tabs: pinnedFirst(tabs.toSpliced(last.index, 0, last.tab)),
  });
  return last.tab;
}
