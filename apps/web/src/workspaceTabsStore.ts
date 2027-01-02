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
      /** Opened to look at, so the next chat opened takes its place. Each side has at most one. */
      readonly preview?: boolean;
      /**
       * Seen open while its thread was not settled, so settling closes it. A thread opened when it
       * was settled already keeps its tab.
       */
      readonly closesOnSettle?: boolean;
      /** On the second side of a split. All tabs of a thread are on the same side. */
      readonly second?: boolean;
    }
  | {
      readonly id: string;
      readonly kind: "panel";
      readonly threadKey: string;
      readonly surfaceId: string;
      readonly second?: boolean;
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

/** Two sides, each with its own tabs. */
export interface WorkspaceSplit {
  readonly direction: SplitDirection;
  /** The second side's share of the workspace, in percent. */
  readonly size: number;
}

export const MIN_SPLIT_SIZE = 25;
export const clampSplitSize = (size: number) =>
  Math.min(100 - MIN_SPLIT_SIZE, Math.max(MIN_SPLIT_SIZE, size));

interface WorkspaceTabsState {
  /** In strip order, both sides together. */
  readonly tabs: readonly WorkspaceTab[];
  /** The latest last. */
  readonly closed: readonly ClosedChat[];
  /** Tab ids, the latest shown last. Each side shows its latest. */
  readonly recentIds: readonly string[];
  /** At most one for each thread. */
  readonly panelViews: readonly PanelView[];
  readonly split: WorkspaceSplit | null;
  /** The side used last is the second one. The route follows it. */
  readonly secondUsed: boolean;
  /** The chat the route shows, which is the one on the side in use. */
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
   * Adds a tab without leaving the chat on screen. With a `spot` it goes before that tab, or last
   * for null, also when the chat has a tab already.
   */
  readonly addChatTab: (
    chat: { threadKey: string; title: string },
    spot?: { readonly second: boolean; readonly beforeId: string | null },
  ) => void;
  /** Shows a chat on the second side, which opens when there is none. */
  readonly openSplit: (
    chat: { threadKey: string; title: string },
    direction: SplitDirection,
  ) => void;
  readonly changeSplit: (change: Partial<WorkspaceSplit>) => void;
  /** Puts all tabs on one side, and keeps what the side in use shows. */
  readonly closeSplit: () => void;
  /** Shows a tab on the other side, before `beforeId` or last, with its thread's other tabs. */
  readonly moveToSide: (id: string, second: boolean, beforeId?: string | null) => void;
  /** Makes a tab the one its side shows. */
  readonly showTab: (id: string) => void;
  /** Records the chat the route shows, whose side becomes the one in use. */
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

type Sides = Pick<WorkspaceTabsState, "tabs" | "recentIds" | "split" | "secondUsed">;

export const isSecond = (tab: WorkspaceTab) => tab.second === true;
export const sideTabs = (tabs: readonly WorkspaceTab[], second: boolean) =>
  tabs.filter((tab) => isSecond(tab) === second);

export function shownTab(
  { tabs, recentIds }: Pick<Sides, "tabs" | "recentIds">,
  second: boolean,
): WorkspaceTab | undefined {
  const side = sideTabs(tabs, second);
  const id = recentIds.findLast((entry) => side.some((tab) => tab.id === entry));
  return side.find((tab) => tab.id === id) ?? side.at(-1);
}

/** The side a thread's tabs are on. One without tabs opens on the side in use. */
export const sideOf = (
  { tabs, split, secondUsed }: Pick<Sides, "tabs" | "split" | "secondUsed">,
  threadKey: string,
) => {
  const tab = tabs.find((entry) => entry.threadKey === threadKey);
  return split !== null && (tab === undefined ? secondUsed : isSecond(tab));
};

const onSide = (tab: WorkspaceTab, second: boolean) =>
  isSecond(tab) === second ? tab : { ...tab, second };

/** A split lasts while both of its sides have tabs. */
function withBothSides<State extends Omit<Sides, "recentIds">>(state: State): State {
  const second = sideTabs(state.tabs, true);
  if (state.split !== null && second.length > 0 && second.length < state.tabs.length) return state;
  if (state.split === null && second.length === 0 && !state.secondUsed) return state;
  const merged = [...sideTabs(state.tabs, false), ...second.map((tab) => onSide(tab, false))];
  return { ...state, tabs: pinnedFirst(merged), split: null, secondUsed: false };
}

/** What a side shows keeps its tab, however long ago it was opened. */
export function withChatTab(
  state: Sides,
  chat: { threadKey: string; draft: boolean; title: string },
  preview = false,
): Pick<Sides, "tabs" | "recentIds"> {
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
  const second = sideOf(state, chat.threadKey);
  const added = { id, kind: "chat" as const, ...chat, preview, ...(second && { second }) };
  if (preview) {
    const replaced = sideTabs(state.tabs, second).find((tab) => tab.kind === "chat" && tab.preview);
    if (replaced !== undefined) {
      return {
        tabs: state.tabs.map((entry) => (entry === replaced ? added : entry)),
        recentIds: recentIds.filter((entry) => entry !== replaced.id),
      };
    }
  }
  const tabs = [...state.tabs, added];
  const chats = tabs.filter((tab) => tab.kind === "chat" && !isPinned(tab));
  if (chats.length <= MAX_CHAT_TABS) return { tabs, recentIds };
  const shown = [false, true].map((side) => shownTab({ tabs, recentIds }, side)?.threadKey);
  // More than one when tabs were unpinned.
  const dropped = chats
    .filter((tab) => !shown.includes(tab.threadKey))
    .toSorted((a, b) => recentIds.indexOf(a.id) - recentIds.indexOf(b.id))
    .slice(0, chats.length - MAX_CHAT_TABS);
  return {
    tabs: tabs.filter((tab) => !dropped.some((entry) => entry === tab)),
    recentIds: recentIds.filter((entry) => !dropped.some(({ id }) => id === entry)),
  };
}

/** The tab counts as used just before the one its side shows, so it is not the first to go. */
function withBackgroundChatTab(
  state: Sides,
  { threadKey, title }: { threadKey: string; title: string },
) {
  const shown = shownTab(state, sideOf(state, threadKey));
  const { tabs, recentIds } = withChatTab(state, { threadKey, title, draft: false });
  return {
    tabs: withoutPreview(tabs, chatTabId(threadKey)),
    recentIds: shown === undefined ? recentIds : touched(recentIds, shown.id),
  };
}

/** The route keeps naming a chat that changes sides, so the side in use goes along with it. */
function withThreadOnSide<
  State extends Omit<Sides, "recentIds"> & Pick<WorkspaceTabsState, "main">,
>(state: State, threadKey: string, second: boolean): State {
  return {
    ...state,
    tabs: state.tabs.map((tab) => (tab.threadKey === threadKey ? onSide(tab, second) : tab)),
    secondUsed: state.main?.threadKey === threadKey ? second : state.secondUsed,
  };
}

/** Puts a thread's tabs before another tab, or last. */
function withThreadAt(
  tabs: readonly WorkspaceTab[],
  threadKey: string,
  beforeId: string | null,
): readonly WorkspaceTab[] {
  if (tabs.some((tab) => tab.id === beforeId && tab.threadKey === threadKey)) return tabs;
  const moved = tabs.filter((tab) => tab.threadKey === threadKey);
  const others = tabs.filter((tab) => tab.threadKey !== threadKey);
  const index = others.findIndex((tab) => tab.id === beforeId);
  return pinnedFirst(others.toSpliced(index === -1 ? others.length : index, 0, ...moved));
}

function restoredSplit(value: unknown): WorkspaceSplit | null {
  const split = value as Partial<WorkspaceSplit> | null;
  if (split?.direction !== "down" && split?.direction !== "right") return null;
  return {
    direction: split.direction,
    size: typeof split.size === "number" ? clampSplitSize(split.size) : 50,
  };
}

/** Before each side had its own tabs, a split named the one chat on its second side. */
function withSecondChat(tabs: readonly WorkspaceTab[], split: unknown): readonly WorkspaceTab[] {
  const threadKey = (split as { readonly threadKey?: unknown } | null)?.threadKey;
  if (typeof threadKey !== "string" || parseScopedThreadKey(threadKey) === null) return tabs;
  const id = chatTabId(threadKey);
  const all = tabs.some((tab) => tab.id === id)
    ? tabs
    : [...tabs, { id, kind: "chat" as const, threadKey, draft: false, title: "" }];
  return all.map((tab) => (tab.threadKey === threadKey ? onSide(tab, true) : tab));
}

function restoredTab(value: unknown): WorkspaceTab[] {
  const tab = value as Partial<Record<string, unknown>> | null;
  if (typeof tab?.threadKey !== "string" || parseScopedThreadKey(tab.threadKey) === null) return [];
  const { threadKey } = tab;
  const side = tab.second === true && { second: true };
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
        ...side,
      },
    ];
  }
  if (tab.kind !== "panel" || typeof tab.surfaceId !== "string") return [];
  const { surfaceId } = tab;
  return [{ id: panelTabId(threadKey, surfaceId), kind: "panel", threadKey, surfaceId, ...side }];
}

function restoredPanelView(value: unknown): PanelView[] {
  const view = value as Partial<PanelView> | null;
  if (typeof view?.threadKey !== "string" || typeof view.surfaceId !== "string") return [];
  return [
    {
      threadKey: view.threadKey,
      surfaceId: view.surfaceId,
      restore: {
        isOpen: view.restore?.isOpen === true,
        maximized: view.restore?.maximized === true,
        surfaceId: typeof view.restore?.surfaceId === "string" ? view.restore.surfaceId : null,
      },
    },
  ];
}

export const useWorkspaceTabsStore = create<WorkspaceTabsState>()(
  persist(
    (set) => ({
      tabs: [],
      recentIds: [],
      panelViews: [],
      split: null,
      secondUsed: false,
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
      addChatTab: (chat, spot) =>
        set((state) => {
          if (spot === undefined) return withBackgroundChatTab(state, chat);
          const { threadKey } = chat;
          // A chat without a tab opens on the side in use.
          const added = withBackgroundChatTab({ ...state, secondUsed: spot.second }, chat);
          const next = withThreadOnSide({ ...state, ...added }, threadKey, spot.second);
          const shown = shownTab(state, spot.second);
          const shownId =
            shown === undefined || state.main?.threadKey === threadKey
              ? chatTabId(threadKey)
              : shown.id;
          return withBothSides({
            ...next,
            tabs: withThreadAt(next.tabs, threadKey, spot.beforeId),
            recentIds: touched(next.recentIds, shownId),
          });
        }),
      openSplit: (chat, direction) =>
        set((state) => {
          const id = chatTabId(chat.threadKey);
          const added = state.tabs.some((tab) => tab.id === id)
            ? { tabs: withoutPreview(state.tabs, id), recentIds: state.recentIds }
            : withBackgroundChatTab(state, chat);
          const split = { direction, size: state.split?.size ?? 50 };
          const next = withThreadOnSide({ ...state, ...added, split }, chat.threadKey, true);
          return withBothSides({ ...next, recentIds: touched(next.recentIds, id) });
        }),
      changeSplit: (change) =>
        set(({ split }) =>
          split === null
            ? {}
            : { split: { ...split, ...change, size: clampSplitSize(change.size ?? split.size) } },
        ),
      closeSplit: () =>
        set((state) => {
          const shown = shownTab(state, state.secondUsed);
          const recentIds = shown ? touched(state.recentIds, shown.id) : state.recentIds;
          return withBothSides({ ...state, recentIds, split: null });
        }),
      moveToSide: (id, second, beforeId = null) =>
        set((state) => {
          const tab = state.tabs.find((entry) => entry.id === id);
          if (tab === undefined || state.split === null) return {};
          const next = withThreadOnSide(state, tab.threadKey, second);
          return withBothSides({
            ...next,
            tabs: withoutPreview(withThreadAt(next.tabs, tab.threadKey, beforeId), id),
            recentIds: touched(state.recentIds, id),
          });
        }),
      showTab: (id) => set(({ recentIds }) => ({ recentIds: touched(recentIds, id) })),
      showMain: (main) => set((state) => ({ main, secondUsed: sideOf(state, main.threadKey) })),
      closeTabs: (ids) =>
        set((state) =>
          withBothSides({
            ...state,
            tabs: state.tabs.filter((tab) => !ids.includes(tab.id)),
            recentIds: state.recentIds.filter((id) => !ids.includes(id)),
          }),
        ),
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
          return withBothSides({
            ...state,
            tabs,
            closed: closed.slice(-MAX_CLOSED_CHATS),
            recentIds: state.recentIds.filter((id) => !ids.includes(id)),
          });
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
      partialize: ({ tabs, recentIds, panelViews, split }) => ({
        tabs,
        recentIds,
        panelViews,
        split,
      }),
      merge: (stored, current) => {
        const saved = stored as
          | Partial<Record<keyof WorkspaceTabsState | "panelView", unknown>>
          | undefined;
        const tabs = Array.isArray(saved?.tabs) ? saved.tabs.flatMap(restoredTab) : [];
        const unique = [...new Map(tabs.map((tab) => [tab.id, tab])).values()];
        // `panelView` is from before each side could show a panel tab.
        const views = Array.isArray(saved?.panelViews) ? saved.panelViews : [saved?.panelView];
        return withBothSides({
          ...current,
          tabs: pinnedFirst(withSecondChat(unique, saved?.split)),
          recentIds: Array.isArray(saved?.recentIds)
            ? saved.recentIds.filter((id): id is string => typeof id === "string")
            : [],
          panelViews: views.flatMap(restoredPanelView),
          split: restoredSplit(saved?.split),
        });
      },
    },
  ),
);

/** The surface filling `panel`'s thread, when the user opened it as a workspace tab. */
export function shownPanelTab(
  views: readonly PanelView[],
  threadKey: string,
  panel: ThreadRightPanelState,
): string | null {
  const view = views.find((entry) => entry.threadKey === threadKey);
  return view !== undefined &&
    panel.isOpen &&
    panel.maximized === true &&
    panel.activeSurfaceId === view.surfaceId &&
    // A side chat opened in the lower half needs the panel's own tabs back.
    panel.bottom?.inUse !== true
    ? view.surfaceId
    : null;
}

const panelOf = (ref: ScopedThreadRef) =>
  selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref);

/** Puts a thread's panel back as it was before one of its tabs filled the workspace. */
export function leavePanelTab(threadKey: string) {
  const { panelViews } = useWorkspaceTabsStore.getState();
  const view = panelViews.find((entry) => entry.threadKey === threadKey);
  if (view === undefined) return;
  useWorkspaceTabsStore.setState({ panelViews: panelViews.filter((entry) => entry !== view) });
  const ref = parseScopedThreadKey(threadKey);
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
  leavePanelTab(threadKey);
  const before = panelOf(ref);
  open?.();
  const store = useRightPanelStore.getState();
  // Only the upper half fills the workspace.
  if (before.bottom?.surfaceIds.includes(surfaceId)) store.moveToHalf(ref, [surfaceId], "top");
  store.activateSurface(ref, surfaceId);
  store.setMaximized(ref, true);
  const id = panelTabId(threadKey, surfaceId);
  useWorkspaceTabsStore.setState((state) => ({
    tabs: state.tabs.some((tab) => tab.id === id)
      ? state.tabs
      : [
          ...state.tabs,
          {
            id,
            kind: "panel",
            threadKey,
            surfaceId,
            ...(sideOf(state, threadKey) && { second: true }),
          },
        ],
    recentIds: touched(state.recentIds, id),
    panelViews: [
      ...state.panelViews,
      {
        threadKey,
        surfaceId,
        restore: {
          isOpen: before.isOpen,
          maximized: before.maximized === true,
          surfaceId: before.activeSurfaceId,
        },
      },
    ],
  }));
}

/** Makes a tab the one its side shows, with its thread's panel to match. */
export function revealTab(tab: WorkspaceTab) {
  const ref = parseScopedThreadKey(tab.threadKey);
  if (ref === null) return;
  const { panelViews, showTab } = useWorkspaceTabsStore.getState();
  if (tab.kind === "chat") leavePanelTab(tab.threadKey);
  else if (shownPanelTab(panelViews, tab.threadKey, panelOf(ref)) !== tab.surfaceId)
    enterPanelTab(ref, tab.surfaceId);
  showTab(tab.id);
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

/** Closes the tabs of a thread that is gone. */
export function closeThreadTabs(ref: ScopedThreadRef) {
  const threadKey = scopedThreadKey(ref);
  const { tabs, closeTabs } = useWorkspaceTabsStore.getState();
  closeTabs(tabs.filter((tab) => tab.threadKey === threadKey).map((tab) => tab.id));
  useWorkspaceTabsStore.setState(({ closed }) => ({
    closed: closed.filter(({ tab }) => tab.threadKey !== threadKey),
  }));
}

/**
 * Puts back the chat tab closed last that is not open again and `exists`. Null without one, or when
 * a panel tab was closed after it.
 */
export function takeClosedChat(exists: (tab: ChatTab) => boolean): ChatTab | null {
  const { tabs, closed, split } = useWorkspaceTabsStore.getState();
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
    tabs: pinnedFirst(
      tabs.toSpliced(last.index, 0, { ...last.tab, second: split !== null && isSecond(last.tab) }),
    ),
  });
  return last.tab;
}
