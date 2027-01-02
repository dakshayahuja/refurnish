import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { useClosedViewStore } from "./closedViewStore";
import { createMemoryStorage, resolveStorage } from "./lib/storage";
import {
  selectThreadRightPanelState,
  type ThreadRightPanelState,
  useRightPanelStore,
} from "./rightPanelStore";
import {
  MAX_PANES,
  neighbourOf,
  panesOf,
  restoredLayout,
  type SplitDirection,
  type SplitEdge,
  withoutPane,
  withPane,
  type WorkspaceLayout,
} from "./workspaceLayout";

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
      /** Opened to look at, so the next chat opened takes its place. Each pane has at most one. */
      readonly preview?: boolean;
      /**
       * Seen open while its thread was not settled, so settling closes it. A thread opened when it
       * was settled already keeps its tab.
       */
      readonly closesOnSettle?: boolean;
      /** All tabs of a thread are in the same pane. */
      readonly pane: number;
    }
  | {
      readonly id: string;
      readonly kind: "panel";
      readonly threadKey: string;
      readonly surfaceId: string;
      readonly pane: number;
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

interface WorkspaceTabsState {
  /** In strip order, all panes together. */
  readonly tabs: readonly WorkspaceTab[];
  /** The latest last. */
  readonly closed: readonly ClosedChat[];
  /** Tab ids, the latest shown last. Each pane shows its latest. */
  readonly recentIds: readonly string[];
  /** At most one for each thread. */
  readonly panelViews: readonly PanelView[];
  /** Each pane has its own tabs, and one of them on screen. */
  readonly layout: WorkspaceLayout;
  /** The pane used last. The route follows it. */
  readonly usedPane: number;
  /** The pane in use fills the workspace for now, whichever it is. */
  readonly zoomed: boolean;
  /** The chat the route shows, which is the one in the pane in use. */
  readonly main: { readonly threadKey: string; readonly draft: boolean } | null;
  /** What the chat picker is open for. */
  readonly picking: "tab" | { readonly pane: number; readonly edge: SplitEdge } | null;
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
    spot?: { readonly pane: number; readonly beforeId: string | null },
  ) => void;
  /** Shows a chat in a new pane on an edge of another one. */
  readonly openSplit: (
    chat: { threadKey: string; title: string },
    edge: SplitEdge,
    pane?: number,
  ) => void;
  /** Turns a pair of chats beside each other into one above the other, or back. */
  readonly turnSplit: (direction: SplitDirection) => void;
  /** Hands a pane's tabs to the one next to it, which keeps what it shows. */
  readonly closePane: (pane: number) => void;
  /** Shows a tab in another pane, before `beforeId` or last, with its thread's other tabs. */
  readonly moveToPane: (id: string, pane: number, beforeId?: string | null) => void;
  /** Makes a tab the one its pane shows. */
  readonly showTab: (id: string) => void;
  /** Records the chat the route shows, whose pane becomes the one in use. */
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

type Panes = Pick<WorkspaceTabsState, "tabs" | "recentIds" | "layout" | "usedPane" | "zoomed">;

export const paneTabs = (tabs: readonly WorkspaceTab[], pane: number) =>
  tabs.filter((tab) => tab.pane === pane);

export function shownTab(
  { tabs, recentIds }: Pick<Panes, "tabs" | "recentIds">,
  pane: number,
): WorkspaceTab | undefined {
  const own = paneTabs(tabs, pane);
  const id = recentIds.findLast((entry) => own.some((tab) => tab.id === entry));
  return own.find((tab) => tab.id === id) ?? own.at(-1);
}

/** The pane a thread's tabs are in. One without tabs opens in the pane in use. */
export const paneOf = (
  { tabs, usedPane }: Pick<Panes, "tabs" | "usedPane">,
  threadKey: string,
): number => tabs.find((entry) => entry.threadKey === threadKey)?.pane ?? usedPane;

const inPane = (tab: WorkspaceTab, pane: number) => (tab.pane === pane ? tab : { ...tab, pane });

/** A pane lasts while it has tabs, and the last one also without. */
function withoutEmptyPanes<State extends Omit<Panes, "recentIds">>(state: State): State {
  let { layout, usedPane } = state;
  for (const pane of panesOf(layout)) {
    if (state.tabs.some((tab) => tab.pane === pane)) continue;
    const left = withoutPane(layout, pane);
    if (left === null) break;
    if (usedPane === pane) usedPane = neighbourOf(layout, pane)!;
    layout = left;
  }
  return { ...state, layout, usedPane, zoomed: state.zoomed && typeof layout !== "number" };
}

/** What a pane shows keeps its tab, however long ago it was opened. */
export function withChatTab(
  state: Pick<Panes, "tabs" | "recentIds" | "layout" | "usedPane">,
  chat: { threadKey: string; draft: boolean; title: string },
  preview = false,
): Pick<Panes, "tabs" | "recentIds"> {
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
  const pane = paneOf(state, chat.threadKey);
  const added = { id, kind: "chat" as const, ...chat, preview, pane };
  if (preview) {
    const replaced = paneTabs(state.tabs, pane).find((tab) => tab.kind === "chat" && tab.preview);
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
  const shown = panesOf(state.layout).map(
    (entry) => shownTab({ tabs, recentIds }, entry)?.threadKey,
  );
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

/** The tab counts as used just before the one its pane shows, so it is not the first to go. */
function withBackgroundChatTab(
  state: Panes,
  { threadKey, title }: { threadKey: string; title: string },
) {
  const shown = shownTab(state, paneOf(state, threadKey));
  const { tabs, recentIds } = withChatTab(state, { threadKey, title, draft: false });
  return {
    tabs: withoutPreview(tabs, chatTabId(threadKey)),
    recentIds: shown === undefined ? recentIds : touched(recentIds, shown.id),
  };
}

/** The route keeps naming a chat that changes panes, so the use goes along with it. */
function withThreadInPane<
  State extends Omit<Panes, "recentIds"> & Pick<WorkspaceTabsState, "main">,
>(state: State, threadKey: string, pane: number): State {
  return {
    ...state,
    tabs: state.tabs.map((tab) => (tab.threadKey === threadKey ? inPane(tab, pane) : tab)),
    usedPane: state.main?.threadKey === threadKey ? pane : state.usedPane,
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

/** Before there could be more than two panes, a split had a second side with a share of its own. */
function restoredSplit(value: unknown): WorkspaceLayout {
  const split = value as { readonly direction?: unknown; readonly size?: unknown } | null;
  const size = typeof split?.size === "number" ? split.size : 50;
  const saved = { direction: split?.direction, children: [0, 1], sizes: [100 - size, size] };
  return restoredLayout(saved) ?? 0;
}

function restoredTab(value: unknown): WorkspaceTab[] {
  const tab = value as Partial<Record<string, unknown>> | null;
  if (typeof tab?.threadKey !== "string" || parseScopedThreadKey(tab.threadKey) === null) return [];
  const { threadKey } = tab;
  const pane = typeof tab.pane === "number" ? tab.pane : tab.second === true ? 1 : 0;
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
        pane,
      },
    ];
  }
  if (tab.kind !== "panel" || typeof tab.surfaceId !== "string") return [];
  const { surfaceId } = tab;
  return [{ id: panelTabId(threadKey, surfaceId), kind: "panel", threadKey, surfaceId, pane }];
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
      layout: 0,
      usedPane: 0,
      zoomed: false,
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
          // A chat without a tab opens in the pane in use.
          const added = withBackgroundChatTab({ ...state, usedPane: spot.pane }, chat);
          const next = withThreadInPane({ ...state, ...added }, threadKey, spot.pane);
          const shown = shownTab(state, spot.pane);
          const shownId =
            shown === undefined || state.main?.threadKey === threadKey
              ? chatTabId(threadKey)
              : shown.id;
          return withoutEmptyPanes({
            ...next,
            tabs: withThreadAt(next.tabs, threadKey, spot.beforeId),
            recentIds: touched(next.recentIds, shownId),
          });
        }),
      openSplit: (chat, edge, at) =>
        set((state) => {
          const id = chatTabId(chat.threadKey);
          const added = state.tabs.some((tab) => tab.id === id)
            ? { tabs: withoutPreview(state.tabs, id), recentIds: state.recentIds }
            : withBackgroundChatTab(state, chat);
          const pane = Math.max(...panesOf(state.layout)) + 1;
          const layout = withPane(state.layout, at ?? state.usedPane, pane, edge);
          const split = { ...state, ...added, layout, zoomed: false };
          const moved = withThreadInPane(split, chat.threadKey, pane);
          const next = withoutEmptyPanes({ ...moved, recentIds: touched(moved.recentIds, id) });
          return panesOf(next.layout).length > MAX_PANES ? {} : next;
        }),
      turnSplit: (direction) =>
        set(({ layout }) =>
          typeof layout === "number" ? {} : { layout: { ...layout, direction } },
        ),
      closePane: (pane) =>
        set((state) => {
          const to = neighbourOf(state.layout, pane);
          if (to === null) return {};
          const shown = shownTab(state, to);
          return withoutEmptyPanes({
            ...state,
            tabs: pinnedFirst([
              ...state.tabs.filter((tab) => tab.pane !== pane),
              ...paneTabs(state.tabs, pane).map((tab) => inPane(tab, to)),
            ]),
            recentIds: shown ? touched(state.recentIds, shown.id) : state.recentIds,
            usedPane: state.usedPane === pane ? to : state.usedPane,
            zoomed: false,
          });
        }),
      moveToPane: (id, pane, beforeId = null) =>
        set((state) => {
          const tab = state.tabs.find((entry) => entry.id === id);
          if (tab === undefined || !panesOf(state.layout).includes(pane)) return {};
          const next = withThreadInPane(state, tab.threadKey, pane);
          return withoutEmptyPanes({
            ...next,
            tabs: withoutPreview(withThreadAt(next.tabs, tab.threadKey, beforeId), id),
            recentIds: touched(state.recentIds, id),
          });
        }),
      showTab: (id) => set(({ recentIds }) => ({ recentIds: touched(recentIds, id) })),
      showMain: (main) => set((state) => ({ main, usedPane: paneOf(state, main.threadKey) })),
      closeTabs: (ids) =>
        set((state) =>
          withoutEmptyPanes({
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
          return withoutEmptyPanes({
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
      partialize: ({ tabs, recentIds, panelViews, layout }) => ({
        tabs,
        recentIds,
        panelViews,
        layout,
      }),
      merge: (stored, current) => {
        const saved = stored as
          | Partial<Record<keyof WorkspaceTabsState | "panelView" | "split", unknown>>
          | undefined;
        const tabs = Array.isArray(saved?.tabs) ? saved.tabs.flatMap(restoredTab) : [];
        const unique = [...new Map(tabs.map((tab) => [tab.id, tab])).values()];
        // `panelView` is from before each pane could show a panel tab.
        const views = Array.isArray(saved?.panelViews) ? saved.panelViews : [saved?.panelView];
        const layout = restoredLayout(saved?.layout) ?? restoredSplit(saved?.split);
        const panes = panesOf(layout);
        return withoutEmptyPanes({
          ...current,
          tabs: pinnedFirst(
            unique.map((tab) => (panes.includes(tab.pane) ? tab : inPane(tab, panes[0]!))),
          ),
          recentIds: Array.isArray(saved?.recentIds)
            ? saved.recentIds.filter((id): id is string => typeof id === "string")
            : [],
          panelViews: views.flatMap(restoredPanelView),
          layout,
          usedPane: panes[0]!,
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
            pane: paneOf(state, threadKey),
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

/** Makes a tab the one its pane shows, with its thread's panel to match. */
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
  const { tabs, closed, layout, usedPane } = useWorkspaceTabsStore.getState();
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
      tabs.toSpliced(last.index, 0, {
        ...last.tab,
        pane: panesOf(layout).includes(last.tab.pane) ? last.tab.pane : usedPane,
      }),
    ),
  });
  return last.tab;
}
