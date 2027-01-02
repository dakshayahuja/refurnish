import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS as DragCSS } from "@dnd-kit/utilities";
import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { threadKey as shellThreadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { resolveTerminalSessionLabel } from "@t3tools/shared/terminalLabelsCopy";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import {
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useShallow } from "zustand/react/shallow";

import {
  FileDiff,
  Files,
  Globe2,
  Maximize2Icon,
  MessageSquareIcon,
  Minimize2Icon,
  PinIcon,
  Plus,
  SearchIcon,
  Smartphone,
  SquareSplitHorizontal,
  SquareSplitVertical,
  TerminalSquare,
  XIcon,
} from "~/classicIcons";
import { useComposerDraftStore } from "../composerDraftStore";
import {
  ComposerHandleContext,
  type ComposerHandleRef,
  useComposerHandleContext,
} from "../composerHandleContext";
import { isElectron } from "../env";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useRightPanelSurfaceClose } from "../hooks/useRightPanelSurfaceClose";
import { startNewThreadFromContext } from "../lib/chatThreadActions";
import { workspaceChatRoute } from "../lib/workspaceChatRoute";
import { splitWorkspaceChat } from "../lib/workspaceTabMenu";
import { focusTerminal, restoreFocusOnThreadReenter } from "../lib/terminalFocus";
import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import { useThreadPreviewState } from "../previewStateStore";
import {
  type RightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "../rightPanelStore";
import {
  readThreadShell,
  useAnyEnvironmentHiding,
  useProject,
  useQuietThreadShell,
} from "../state/entities";
import { useKnownTerminalSessions } from "../state/terminalSessions";
import { environmentThreadShells } from "../state/threads";
import type { ThreadRouteTarget } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";
import {
  enterPanelTab,
  leavePanelTab,
  panelTabId,
  revealTab,
  shownPanelTab,
  shownTab,
  paneOf,
  paneTabs,
  chatTabId,
  useWorkspaceTabsStore,
  type WorkspaceTab,
} from "../workspaceTabsStore";
import {
  MAX_PANES,
  neighbourOf,
  type PaneRect,
  panesOf,
  placeLayout,
  type SplitDirection,
  type SplitEdge,
  WHOLE,
  withDivider,
  type WorkspaceLayout,
} from "../workspaceLayout";
import {
  BackgroundThreadContext,
  CloseChatTabContext,
  HiddenThreadContext,
  NarrowPaneContext,
  SecondChatContext,
} from "./chat/backgroundThread";
import type { ChatComposerHandle } from "./chat/ChatComposer";
import { threadContextDropTargetProps } from "./chat/threadContextDrag";
import { OpenChatDialog } from "./OpenChatDialog";
import { ProjectFavicon } from "./ProjectFavicon";
import { surfaceTitle } from "./RightPanelTabs";
import {
  JumpHintBadge,
  resolveSidebarThreadStatus,
  TopStatusIcon,
} from "./sidebar/SidebarThreadRow";
import { useThreadTerminalActions } from "./terminal/useThreadTerminalActions";
import { Button } from "./ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "./ui/menu";
import { PanelTabCloseButton } from "./ui/panel-tab-close-button";
import { ScrollArea } from "./ui/scroll-area";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { useSidebarMobile } from "./ui/sidebar";
import { useNewTabKey } from "./newTabKey";
import { type PaneDrop, PaneDropArea, type PaneDropTarget } from "./SplitDropArea";
import { DragGhost } from "./chat/ThreadContextDragGhost";
import { TabDropSpot, useTabDragPoint } from "./TabDropSpot";
import { TabNumbersContext, useTabJumpKeys } from "./tabJumpKeys";
import { PaneDividers, paneStyle } from "./WorkspaceSplit";

/** The kinds a workspace tab can show; the rest belong beside their chat. */
const SURFACE_ICONS = {
  terminal: TerminalSquare,
  preview: Globe2,
  diff: FileDiff,
  files: Files,
  file: Files,
  device: Smartphone,
} as const;
type TabSurface = Extract<RightPanelSurface, { kind: keyof typeof SURFACE_ICONS }>;
const isTabSurface = (surface: RightPanelSurface): surface is TabSurface =>
  surface.kind in SURFACE_ICONS;

const EMPTY_SURFACES: readonly RightPanelSurface[] = [];

// The strip is the window's title bar, so its tabs sit level with the native window buttons and
// the sidebar's controls. The thread's own header follows below it.
const STRIP_HEIGHT = "calc(var(--workspace-topbar-height) / 2 + 1.125rem)";
// Each chat's panel controls are fixed to the window's edges, and must be in the pane's own corner.
const PANE_TOP = "--workspace-pane-top";
const PANE_RIGHT = "--workspace-pane-right";
const CONTENT_STYLE = {
  "--workspace-topbar-height": "40px",
  "--workspace-controls-top": `calc(max(env(titlebar-area-y, 0px), var(${PANE_TOP}, 0px)) + var(--workspace-tabs-height))`,
  "--workspace-controls-right": `calc(var(--workspace-window-controls-right) + var(${PANE_RIGHT}, 0px))`,
  "--workspace-titlebar-content-left": "var(--workspace-gutter-start)",
  "--workspace-native-controls-inset": "0px",
} as CSSProperties;
const OUTER_STYLE = {
  "--workspace-tabs-height": STRIP_HEIGHT,
  "--workspace-window-controls-right": "var(--workspace-controls-right)",
} as CSSProperties;

// Narrower than this, a chat and its side panel do not fit beside each other.
const CHAT_AND_PANEL_WIDTH = 750;

const TAB_DRAG_MODIFIERS = [restrictToHorizontalAxis, restrictToFirstScrollableAncestor];

const CONTENT_CLASS = "flex min-h-0 min-w-0 flex-1 flex-col";
// A panel tab has its own tab in the strip, so the panel's tab row and controls would repeat it.
const PANEL_TAB_CLASS =
  "[&_[data-right-panel-tabbar]]:hidden [&_[data-right-panel-bottom]]:hidden [&_[data-workspace-titlebar-controls]]:hidden";

const scrollIntoView = (node: Element | null) =>
  node?.scrollIntoView({ block: "nearest", inline: "nearest" });

function useThreadSurfaces(ref: ScopedThreadRef | null) {
  return useRightPanelStore((state) =>
    ref === null ? EMPTY_SURFACES : selectThreadRightPanelState(state.byThreadKey, ref).surfaces,
  );
}

/** Names a thread's panel surfaces the way its panel does. */
function useSurfaceTitles(ref: ScopedThreadRef | null) {
  const m = useMessages();
  const sessions = useThreadPreviewState(ref).sessions;
  const terminals = useKnownTerminalSessions({
    environmentId: ref?.environmentId ?? null,
    threadId: ref?.threadId ?? null,
  });
  const labels = new Map(
    (terminals ?? []).map((session) => [
      session.target.terminalId,
      resolveTerminalSessionLabel(session.target.terminalId, session.state.summary, m),
    ]),
  );
  return {
    labels,
    titleOf: (surface: RightPanelSurface) => surfaceTitle(surface, sessions, labels, m),
  };
}

/** What one pane of the workspace shows. */
export interface WorkspaceSide {
  readonly target: ThreadRouteTarget;
  /** The route names this chat. It names the one in the pane in use. */
  readonly routed: boolean;
  /** There are other panes. */
  readonly beside: boolean;
}

/** Where a chat is, as its route would say. */
function useChatTarget(threadKey: string | null): ThreadRouteTarget | null {
  const ref = threadKey === null ? null : parseScopedThreadKey(threadKey);
  const sent = useQuietThreadShell(ref) !== null;
  const draftId = useComposerDraftStore((store) => ref && store.getDraftIdByRef(ref));
  if (ref === null) return null;
  return draftId === null || sent ? { kind: "server", threadRef: ref } : { kind: "draft", draftId };
}

/** One pane's composer ref, which also sets the whole app's while it is `shared`. */
function paneComposer() {
  let handle: ChatComposerHandle | null = null;
  let app: ComposerHandleRef | null = null;
  return {
    ref: {
      get current() {
        return handle;
      },
      set current(next) {
        handle = next;
        if (app !== null) app.current = next;
      },
    } satisfies ComposerHandleRef,
    share: (next: ComposerHandleRef | null) => {
      app = next;
      if (app !== null) app.current = handle;
    },
  };
}

/** A composer ref for a pane. The sidebar and the search reach the one in use. */
function usePaneComposer(used: boolean) {
  const app = useComposerHandleContext();
  const [composer] = useState(paneComposer);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- points the app's composer ref at the pane in use
  useLayoutEffect(() => composer.share(used ? app : null), [app, composer, used]);
  return composer.ref;
}

const paneOfElement = (element: Element) =>
  Number(element.closest<HTMLElement>("[data-workspace-pane]")?.dataset.workspacePane);

/** Takes the focus from the other panes, so that typing goes to the one in use. */
function releaseFocus(body: HTMLElement | null, pane: number) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !body?.contains(focused)) return;
  if (paneOfElement(focused) !== pane) focused.blur();
}

/** What the tabs do. `threadKey` is the chat the route names. */
function useTabActions(threadKey: string | null, body: HTMLElement | null) {
  const navigate = useNavigate();
  const background = use(BackgroundThreadContext);
  const goTo = async (key: string, replace = false) => {
    const route = workspaceChatRoute(key);
    if (route !== null && key !== threadKey) await navigate({ ...route, replace });
  };
  const takePane = (pane: number) => {
    const state = useWorkspaceTabsStore.getState();
    if (state.usedPane === pane || background || !panesOf(state.layout).includes(pane)) return;
    useWorkspaceTabsStore.setState({ usedPane: pane });
    releaseFocus(body, pane);
    const shown = shownTab(state, pane);
    if (shown) void goTo(shown.threadKey, true);
  };
  const activate = (tab: WorkspaceTab) => {
    const store = useWorkspaceTabsStore.getState();
    const isNew = shownTab(store, tab.pane)?.id !== tab.id;
    useWorkspaceTabsStore.setState({ usedPane: tab.pane });
    releaseFocus(body, tab.pane);
    revealTab(tab);
    const ref = parseScopedThreadKey(tab.threadKey);
    if (isNew && tab.kind === "panel" && ref !== null) {
      const surface = selectThreadRightPanelState(
        useRightPanelStore.getState().byThreadKey,
        ref,
      ).surfaces.find((entry) => entry.id === tab.surfaceId);
      if (surface?.kind === "terminal") focusTerminal(ref, surface.activeTerminalId);
    }
    return goTo(tab.threadKey);
  };
  const close = (ids: readonly string[]) => {
    const state = useWorkspaceTabsStore.getState();
    const { closeChats, layout, usedPane } = state;
    const stays = (tab: WorkspaceTab) => !ids.includes(tab.id);
    /** What a pane shows once these tabs are closed: for the one on screen, its neighbour. */
    const after = (pane: number) => {
      const shown = shownTab(state, pane);
      if (shown === undefined || stays(shown)) return shown;
      const tabs = paneTabs(state.tabs, pane);
      return tabs.slice(tabs.indexOf(shown)).find(stays) ?? tabs.findLast(stays);
    };
    const others = panesOf(layout).filter((pane) => pane !== usedPane);
    const closeAll = () => {
      closeChats(ids);
      for (const pane of others) {
        const tab = after(pane);
        if (tab !== undefined && tab !== shownTab(state, pane)) revealTab(tab);
      }
    };
    const used = after(usedPane);
    if (used === undefined) {
      const beside = neighbourOf(layout, usedPane);
      const next = [...(beside === null ? [] : [beside]), ...others]
        .map(after)
        .find((tab) => tab !== undefined);
      if (next !== undefined) {
        // The pane goes with its tab. The route leaves first, so its chat does not move over.
        useWorkspaceTabsStore.setState({ zoomed: false });
        void activate(next).then(closeAll);
        return;
      }
    }
    closeAll();
    if (used === undefined) void navigate({ to: "/" });
    else if (used !== shownTab(state, usedPane)) void activate(used);
  };
  /** Shows a tab in another pane, before another tab or last. */
  const moveOver = (tab: WorkspaceTab, pane: number, beforeId: string | null = null) => {
    revealTab(tab);
    useWorkspaceTabsStore.getState().moveToPane(tab.id, pane, beforeId);
    const left = shownTab(useWorkspaceTabsStore.getState(), tab.pane);
    if (left !== undefined && left.threadKey !== tab.threadKey) revealTab(left);
    void goTo(tab.threadKey);
  };
  const closePane = (pane: number) => {
    const before = useWorkspaceTabsStore.getState().usedPane;
    useWorkspaceTabsStore.getState().closePane(pane);
    const state = useWorkspaceTabsStore.getState();
    const shown = shownTab(state, state.usedPane);
    if (shown && state.usedPane !== before) void activate(shown);
  };
  /** Fills the workspace with one pane, or shows all of them again. */
  const toggleZoom = (pane: number) => {
    takePane(pane);
    useWorkspaceTabsStore.setState(({ zoomed, layout }) => ({
      zoomed: !zoomed && typeof layout !== "number",
    }));
  };
  return { takePane, activate, close, goTo, moveOver, closePane, toggleZoom };
}
type TabActions = ReturnType<typeof useTabActions>;

/**
 * Chats, and panel tabs such as terminals, as tabs over the thread. A split has several panes, each
 * with its own tabs and one of them on screen. A tab only points: each click shows its thread in its
 * pane's ChatView, and a panel tab fills that pane with the thread's panel, so nothing runs or
 * renders twice.
 */
export function WorkspaceTabs({
  target,
  children,
}: {
  readonly target: ThreadRouteTarget;
  readonly children: (side: WorkspaceSide) => ReactNode;
}) {
  const { isMobile } = useSidebarMobile();
  const draftId = target.kind === "draft" ? target.draftId : null;
  const draftKey = useComposerDraftStore((store) => {
    if (draftId === null) return null;
    const draft = store.getDraftSession(draftId) ?? store.getPromotedDraftRedirect(draftId);
    // A draft names its project too, which would make the key the project's.
    return draft === null
      ? null
      : scopedThreadKey(scopeThreadRef(draft.environmentId, draft.threadId));
  });
  const threadKey = target.kind === "server" ? scopedThreadKey(target.threadRef) : draftKey;
  const shown = !isMobile && threadKey !== null;
  const draft = target.kind === "draft";
  const routedPane = useWorkspaceTabsStore((state) =>
    threadKey === null ? state.usedPane : paneOf(state, threadKey),
  );
  const savedLayout = useWorkspaceTabsStore((state) => state.layout);
  const layout = shown ? savedLayout : routedPane;
  const panes = panesOf(layout);
  // A route not recorded yet already decides which pane is in use, before its chat takes the focus.
  const usedPane = useWorkspaceTabsStore((state) =>
    shown && state.main?.threadKey === threadKey ? state.usedPane : routedPane,
  );
  const keys = useWorkspaceTabsStore(
    useShallow((state) =>
      panes.map((pane) =>
        pane === routedPane ? threadKey : (shownTab(state, pane)?.threadKey ?? null),
      ),
    ),
  );
  const isSplit = panes.length > 1;
  const zoomed = useWorkspaceTabsStore((state) => state.zoomed) && isSplit;
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the workspace, whose width the window and the sidebar both change
  useEffect(() => {
    if (body === null) return;
    const measure = () => setNarrow(body.offsetWidth < 2 * CHAT_AND_PANEL_WIDTH);
    measure();
    return observeResize(body, measure);
  }, [body]);
  const views = useWorkspaceTabsStore((state) => state.panelViews);
  const sidePanelOpen = useRightPanelStore((state) =>
    keys.some((key) => {
      const ref = key === null ? null : parseScopedThreadKey(key);
      if (ref === null) return false;
      const panel = selectThreadRightPanelState(state.byThreadKey, ref);
      return panel.isOpen && shownPanelTab(views, key!, panel) === null;
    }),
  );
  // Of two chats, the second makes room below for as long as a side panel is open.
  const makesRoom =
    narrow &&
    sidePanelOpen &&
    typeof layout !== "number" &&
    layout.direction === "right" &&
    panes.length === 2;
  const drawn: WorkspaceLayout = makesRoom ? { ...layout, direction: "down" } : layout;
  const places = placeLayout(drawn).panes;
  const actions = useTabActions(threadKey, body);
  const { takePane } = actions;
  const takePaneOf = useEffectEvent((slot: Element) => takePane(paneOfElement(slot)));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a browser page is drawn outside the chats, so its focus is only heard on the document
  useEffect(() => {
    if (body === null || !isSplit) return;
    const onFocusIn = () => {
      const page = document.activeElement?.closest<HTMLElement>("[data-preview-viewport]");
      const tabId = page?.dataset.previewViewport;
      if (tabId === undefined) return;
      const slot = body.querySelector(`[data-browser-surface-slot="${CSS.escape(tabId)}"]`);
      if (slot) takePaneOf(slot);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [body, isSplit]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records which chat the route shows in the tab store, whose pane comes into use
  useLayoutEffect(() => {
    if (threadKey === null) return;
    const before = useWorkspaceTabsStore.getState().usedPane;
    useWorkspaceTabsStore.getState().showMain({ threadKey, draft });
    const after = useWorkspaceTabsStore.getState().usedPane;
    const ref = parseScopedThreadKey(threadKey);
    if (before === after || ref === null) return;
    // Its chat may have been on screen already, and then does not take the focus by itself.
    releaseFocus(body, after);
    restoreFocusOnThreadReenter(ref, document);
  }, [body, draft, threadKey]);
  const shownKeys = keys.join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- gives the threads that left the screen their panels back, in the right panel's external store
  useEffect(() => {
    if (!shown) return;
    const onScreen = shownKeys.split("\n");
    for (const view of useWorkspaceTabsStore.getState().panelViews)
      if (!onScreen.includes(view.threadKey)) leavePanelTab(view.threadKey);
  }, [shown, shownKeys]);

  return (
    <div
      ref={setBody}
      className={shown ? "relative min-h-0 min-w-0 flex-1" : "contents"}
      style={shown ? OUTER_STYLE : undefined}
    >
      {/* In the order they were opened, since a chat that changes places in the page starts over. */}
      {panes
        .toSorted((a, b) => a - b)
        .map((pane) => (
          <WorkspacePane
            key={pane}
            pane={pane}
            threadKey={keys[panes.indexOf(pane)] ?? null}
            routed={pane === routedPane ? target : null}
            used={pane === usedPane}
            shown={shown}
            rect={zoomed && pane === usedPane ? WHOLE : places.get(pane)!}
            away={zoomed && pane !== usedPane}
            layout={layout}
            zoomed={zoomed}
            makesRoom={makesRoom}
            actions={actions}
          >
            {children}
          </WorkspacePane>
        ))}
      {/* Last, so that they are cut out of the tab bars, which drag the window. */}
      {zoomed ? null : (
        <PaneDividers
          layout={drawn}
          onResize={(divider, size) =>
            useWorkspaceTabsStore.setState((state) => ({
              layout: withDivider(state.layout, divider, size),
            }))
          }
        />
      )}
      {shown ? <ChatPicker threadKey={threadKey} actions={actions} /> : null}
    </div>
  );
}

/** A tab bar over a whole chat, with its own side panel, terminal drawer and thread details. */
function WorkspacePane({
  pane,
  threadKey,
  routed,
  used,
  shown,
  rect,
  away,
  layout,
  zoomed,
  makesRoom,
  actions,
  children,
}: {
  readonly pane: number;
  /** The chat it shows. */
  readonly threadKey: string | null;
  /** Set when the route names that chat. */
  readonly routed: ThreadRouteTarget | null;
  readonly used: boolean;
  /** False on a phone-sized window, where the chat has no tabs. */
  readonly shown: boolean;
  readonly rect: PaneRect;
  /** Another pane fills the workspace. This one stays as it is behind it. */
  readonly away: boolean;
  readonly layout: WorkspaceLayout;
  readonly zoomed: boolean;
  readonly makesRoom: boolean;
  readonly actions: TabActions;
  readonly children: (side: WorkspaceSide) => ReactNode;
}) {
  const gt = useGT();
  const ownTarget = useChatTarget(threadKey);
  const target = routed ?? ownTarget;
  const panelTab = usePanelTabShown(threadKey) !== null;
  const composer = usePaneComposer(used);
  const background = use(BackgroundThreadContext);
  const hidden = use(HiddenThreadContext);
  const panes = panesOf(layout);
  const beside = panes.length > 1;
  const number = panes.indexOf(pane) + 1;
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  const { x, y, width, height } = rect;
  const atRight = x + width > 99.9;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the pane, since each chat's controls are fixed to the window's edges
  useLayoutEffect(() => {
    const workspace = element?.parentElement;
    if (!element || !workspace || !shown) return;
    const measure = () => {
      const bounds = element.getBoundingClientRect();
      element.style.setProperty(PANE_TOP, `${y === 0 ? 0 : bounds.top}px`);
      const right = atRight ? 0 : workspace.getBoundingClientRect().right - bounds.right;
      element.style.setProperty(PANE_RIGHT, `${right}px`);
      setNarrow(bounds.width < CHAT_AND_PANEL_WIDTH);
    };
    measure();
    return observeResize(element, measure);
  }, [atRight, element, shown, y]);
  // The split's own buttons act on the layout, whichever pane they are in.
  const takeUse = ({ target: pressed }: SyntheticEvent) => {
    if (!(pressed instanceof Element && pressed.closest("[data-split-controls]")))
      actions.takePane(pane);
  };
  return (
    <section
      ref={setElement}
      aria-label={shown && beside ? gt`Chat ${{ number }}` : undefined}
      data-workspace-pane={pane}
      inert={away}
      onPointerDownCapture={takeUse}
      onFocusCapture={takeUse}
      style={
        shown
          ? ({
              ...paneStyle(rect),
              // One above the other, each message box gets its share of the room to grow.
              ...(beside && { "--composer-room": `${(height * 40) / 100}dvh` }),
            } as CSSProperties)
          : undefined
      }
      className={
        shown
          ? cn(
              "absolute flex flex-col border-border bg-background",
              x > 0 && "border-l",
              y > 0 && "border-t",
              away && "invisible **:invisible!",
            )
          : "contents"
      }
    >
      <BackgroundThreadContext value={background || !used}>
        <HiddenThreadContext value={hidden || away}>
          {shown && threadKey !== null ? (
            <WorkspaceTabStrip
              pane={pane}
              threadKey={threadKey}
              // Only the chat the route names is recorded from here.
              routed={routed === null ? null : { draft: routed.kind === "draft" }}
              rect={rect}
              layout={layout}
              zoomed={zoomed}
              makesRoom={makesRoom}
              actions={actions}
            />
          ) : null}
          <div
            style={shown ? CONTENT_STYLE : undefined}
            className={
              shown
                ? cn(
                    CONTENT_CLASS,
                    panelTab && PANEL_TAB_CLASS,
                    // Its header is not the window's title bar.
                    (x > 0 || y > 0) && "[&_.drag-region]:[-webkit-app-region:no-drag]",
                  )
                : "contents"
            }
          >
            {target === null ? null : (
              <SecondChatContext value={routed === null}>
                <CloseChatTabContext
                  value={
                    shown && threadKey !== null ? () => actions.close([chatTabId(threadKey)]) : null
                  }
                >
                  <ComposerHandleContext value={composer}>
                    <NarrowPaneContext value={beside && narrow}>
                      {children({ target, routed: routed !== null, beside })}
                    </NarrowPaneContext>
                  </ComposerHandleContext>
                </CloseChatTabContext>
              </SecondChatContext>
            )}
          </div>
        </HiddenThreadContext>
      </BackgroundThreadContext>
    </section>
  );
}

function usePanelTabShown(threadKey: string | null) {
  const views = useWorkspaceTabsStore((state) => state.panelViews);
  return useRightPanelStore((state) => {
    const ref = threadKey === null ? null : parseScopedThreadKey(threadKey);
    return ref === null
      ? null
      : shownPanelTab(views, threadKey!, selectThreadRightPanelState(state.byThreadKey, ref));
  });
}

function WorkspaceTabStrip({
  pane,
  threadKey,
  routed,
  rect,
  layout,
  zoomed,
  makesRoom,
  actions,
}: {
  readonly pane: number;
  /** The chat its pane shows. */
  readonly threadKey: string;
  /** Set when the route names that chat. */
  readonly routed: { readonly draft: boolean } | null;
  readonly rect: PaneRect;
  readonly layout: WorkspaceLayout;
  readonly zoomed: boolean;
  /** The second of two chats is below for now, whatever the layout says. */
  readonly makesRoom: boolean;
  readonly actions: TabActions;
}) {
  const gt = useGT();
  const panes = panesOf(layout);
  const beside = panes.length > 1;
  const number = panes.indexOf(pane) + 1;
  const canSplit = panes.length < MAX_PANES;
  const allTabs = useWorkspaceTabsStore((state) => state.tabs);
  const tabs = paneTabs(allTabs, pane);
  const shownSurface = usePanelTabShown(threadKey);
  const activeId =
    shownSurface === null ? chatTabId(threadKey) : panelTabId(threadKey, shownSurface);
  const title = useQuietThreadShell(parseScopedThreadKey(threadKey))?.title ?? "";
  const isRouted = routed !== null;
  const unused = use(BackgroundThreadContext) && beside;
  const draft = routed?.draft === true;
  const gone = useGoneTabIds(tabs, isRouted ? activeId : null);
  // A press that moves less than this still counts as a click.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [strip, setStrip] = useState<HTMLElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the open tab in sight when the window or another pane takes room from the strip
  useEffect(() => {
    if (strip === null) return;
    return observeResize(strip, () =>
      scrollIntoView(strip.querySelector('[data-active-workspace-tab="true"]')),
    );
  }, [strip]);
  // The panes a dragged tab can go to.
  const [dropTargets, setDropTargets] = useState<readonly PaneDropTarget[]>([]);
  const drop = useRef<PaneDrop | null>(null);
  const splitWith = (
    tab: Extract<WorkspaceTab, { kind: "chat" }>,
    edge: SplitEdge,
    at: number = pane,
  ) => {
    if (splitWorkspaceChat(tab, edge, at)) void actions.goTo(tab.threadKey);
  };
  const onDragStart = ({ active }: DragStartEvent) => {
    drop.current = null;
    const tab = tabs.find((entry) => entry.id === active.id);
    const workspace = strip?.closest("[data-workspace-pane]")?.parentElement;
    if (!tab || !workspace) return;
    // Its own pane goes when nothing stays in it, which makes room for a new one.
    const isAlone = tabs.every((entry) => entry.threadKey === tab.threadKey);
    const elements = workspace.querySelectorAll<HTMLElement>("[data-workspace-pane]:not([inert])");
    setDropTargets(
      [...elements].flatMap((element): PaneDropTarget[] => {
        const isOwn = paneOfElement(element) === pane;
        const canSplitHere = tab.kind === "chat" && (canSplit || (isAlone && !isOwn));
        if (isOwn && !canSplitHere) return [];
        const bar = element.querySelector<HTMLElement>("[data-workspace-tabs]");
        const area = isOwn ? bar?.nextElementSibling : element;
        if (!bar || !area) return [];
        return [
          {
            pane: paneOfElement(element),
            bounds: area.getBoundingClientRect(),
            strip: isOwn ? null : bar,
            canSplit: canSplitHere,
          },
        ];
      }),
    );
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDropTargets([]);
    const tab = tabs.find((entry) => entry.id === active.id);
    const to = drop.current;
    if (to !== null && tab && "beforeId" in to) actions.moveOver(tab, to.pane, to.beforeId);
    else if (to !== null && tab?.kind === "chat" && "edge" in to) splitWith(tab, to.edge, to.pane);
    else if (over) useWorkspaceTabsStore.getState().moveTab(String(active.id), String(over.id));
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records what the route shows in the persisted tab store, before a settled tab left behind closes
  useLayoutEffect(() => {
    if (!isRouted || shownSurface !== null) return;
    useWorkspaceTabsStore.getState().showChat({ threadKey, draft, title });
  }, [draft, isRouted, shownSurface, threadKey, title]);
  const dropGone = useEffectEvent(() => {
    for (const { threadKey, surfaceId } of useWorkspaceTabsStore.getState().panelViews)
      if (gone.includes(panelTabId(threadKey, surfaceId))) leavePanelTab(threadKey);
    useWorkspaceTabsStore.getState().closeTabs(gone);
  });
  const goneKey = gone.join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops tabs from the persisted tab store once their draft or panel tab no longer exists
  useEffect(() => {
    if (goneKey !== "") dropGone();
  }, [goneKey]);

  const jump = useTabJumpKeys(
    strip,
    (id) => {
      const tab = tabs.find((entry) => entry.id === id);
      if (tab) void actions.activate(tab);
    },
    beside ? () => actions.toggleZoom(pane) : undefined,
  );
  /** A project's empty new chat is used again, and may have its tab in another pane. */
  const takeNewChat = (key: string) => {
    const all = useWorkspaceTabsStore.getState().tabs;
    const tab = all.find((entry) => entry.id === chatTabId(key));
    if (!tab || tab.pane === pane) return;
    if (paneTabs(all, tab.pane).some((entry) => entry.threadKey !== key))
      actions.moveOver(tab, pane);
  };
  const nextPane = panes[number % panes.length]!;
  const closeOthers = (list: readonly WorkspaceTab[], kept?: WorkspaceTab) =>
    actions.close(
      list
        .filter((entry) => entry.kind === "chat" && entry.pinned !== true && entry !== kept)
        .map((entry) => entry.id),
    );
  // The strips at the window's top are its title bar. The one in its left corner makes way for the
  // sidebar's button, and the one in its right corner for the native window buttons.
  const atTop = rect.y === 0;
  const atLeft = rect.x === 0;
  const atRight = rect.x + rect.width > 99.9;

  return (
    <nav
      aria-label={number > 1 ? gt`Open tabs of chat ${{ number }}` : gt`Open tabs`}
      data-workspace-tabs=""
      data-side-unused={unused ? "" : undefined}
      ref={setStrip}
      {...threadContextDropTargetProps()}
      className={cn(
        "relative z-10 flex h-(--workspace-tabs-height) shrink-0 items-end bg-background pr-2 pb-1 pl-2",
        isElectron && atTop && "drag-region pr-3",
        isElectron && atTop && atRight && "wco:pr-(--workspace-native-controls-inset)",
        atTop && atLeft && COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      <ScrollArea
        radius="none"
        hideScrollbars
        scrollFade
        className="h-7 w-auto min-w-0"
        data-drag-region-clipped-no-drag=""
      >
        <div className="flex h-7 w-max items-center gap-1">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={TAB_DRAG_MODIFIERS}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onDragCancel={() => setDropTargets([])}
          >
            <SortableContext
              items={tabs.map((tab) => tab.id)}
              strategy={horizontalListSortingStrategy}
            >
              <TabNumbersContext value={jump.numbered}>
                {tabs.map((tab, index) =>
                  gone.includes(tab.id) ? null : tab.kind === "chat" ? (
                    <ChatTab
                      key={tab.id}
                      tab={tab}
                      active={tab.id === activeId}
                      main={isRouted && tab.threadKey === threadKey}
                      panes={panes.length}
                      onSplit={(direction) => splitWith(tab, direction)}
                      onMoveOver={() => actions.moveOver(tab, nextPane)}
                      onActivate={() => void actions.activate(tab)}
                      onClose={() => actions.close([tab.id])}
                      onCloseOthers={() => closeOthers(tabs, tab)}
                      onCloseToRight={() => closeOthers(tabs.slice(index + 1))}
                    />
                  ) : (
                    <PanelTab
                      key={tab.id}
                      tab={tab}
                      active={tab.id === activeId}
                      panes={panes.length}
                      onMoveOver={() => actions.moveOver(tab, nextPane)}
                      onActivate={() => void actions.activate(tab)}
                    />
                  ),
                )}
              </TabNumbersContext>
            </SortableContext>
          </DndContext>
        </div>
      </ScrollArea>
      <AddTabMenu
        threadKey={threadKey}
        tabs={tabs}
        onSplit={
          canSplit
            ? (edge) => useWorkspaceTabsStore.setState({ picking: { pane, edge } })
            : undefined
        }
        onShowChat={() => leavePanelTab(threadKey)}
        onNewChat={takeNewChat}
      />
      {beside ? (
        <SplitControls
          // Two chats can swap between a row and a column. With more, a tab is dragged there.
          turnFrom={
            panes.length === 2 &&
            number === 2 &&
            !makesRoom &&
            !zoomed &&
            typeof layout !== "number"
              ? layout.direction
              : null
          }
          zoomed={zoomed}
          count={panes.length}
          zoomKey={jump.zoomKey}
          onZoom={() => actions.toggleZoom(pane)}
          onClose={() => actions.closePane(pane)}
        />
      ) : null}
      <TabDropSpot
        pane={pane}
        strip={strip}
        environmentId={parseScopedThreadKey(threadKey)!.environmentId}
      />
      {dropTargets.map((target) => (
        <PaneDropArea
          key={target.pane}
          target={target}
          onDrop={(next) => {
            drop.current = next;
          }}
        />
      ))}
    </nav>
  );
}

/** Asks for the chat of a new tab, or for the one to put beside another. */
function ChatPicker({
  threadKey,
  actions,
}: {
  readonly threadKey: string;
  readonly actions: TabActions;
}) {
  const gt = useGT();
  const picking = useWorkspaceTabsStore((state) => state.picking);
  if (picking === null) return null;
  return (
    <OpenChatDialog
      label={picking === "tab" ? gt`Open a chat in a new tab` : gt`Choose a chat for the split`}
      excludeKeys={[threadKey]}
      onClose={() => useWorkspaceTabsStore.setState({ picking: null })}
      onSelect={(thread) => {
        const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
        const chat = { threadKey: key, title: thread.title };
        const { addChatTab, openSplit } = useWorkspaceTabsStore.getState();
        useWorkspaceTabsStore.setState({ picking: null });
        leavePanelTab(key);
        if (picking === "tab") addChatTab(chat);
        else openSplit(chat, picking.edge, picking.pane);
        void actions.goTo(key);
      }}
    />
  );
}

function SplitControls({
  turnFrom,
  zoomed,
  count,
  zoomKey,
  onZoom,
  onClose,
}: {
  /** The direction the button changes, or null without the button. */
  readonly turnFrom: SplitDirection | null;
  readonly zoomed: boolean;
  readonly count: number;
  /** Null where there is no key for it. */
  readonly zoomKey: string | null;
  readonly onZoom: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const turnSplit = useWorkspaceTabsStore((state) => state.turnSplit);
  const sideBySide = turnFrom === "right";
  const zoomLabel = zoomed ? gt`Show all ${{ count }} chats` : gt`Focus this chat`;
  return (
    <div
      role="group"
      aria-label={gt`Split`}
      data-split-controls=""
      className="ms-auto flex shrink-0 items-center gap-0.5 ps-2"
    >
      {turnFrom === null ? null : (
        <StripButton
          label={sideBySide ? gt`Move below` : gt`Move to the right`}
          onClick={() => turnSplit(sideBySide ? "down" : "right")}
        >
          {sideBySide ? <SquareSplitVertical /> : <SquareSplitHorizontal />}
        </StripButton>
      )}
      <StripButton label={zoomLabel} shortcut={zoomKey} onClick={onZoom}>
        {zoomed ? <Minimize2Icon /> : <Maximize2Icon />}
      </StripButton>
      {zoomed ? null : (
        <StripButton label={gt`Close split`} onClick={onClose}>
          <XIcon />
        </StripButton>
      )}
    </div>
  );
}

function StripButton({
  label,
  shortcut = null,
  onClick,
  children,
}: {
  readonly label: string;
  readonly shortcut?: string | null;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      side="bottom"
      render={<Button aria-label={label} size="icon-sm" variant="ghost-muted" onClick={onClick} />}
      label={shortcut === null ? label : `${label} (${shortcut})`}
    >
      {children}
    </SharedTooltipTrigger>
  );
}

/** Tabs whose draft was discarded or whose panel tab closed. */
function useGoneTabIds(tabs: readonly WorkspaceTab[], routedId: string | null): readonly string[] {
  const panels = useRightPanelStore((state) => state.byThreadKey);
  const drafts = useComposerDraftStore((state) => state.draftThreadsByThreadKey);
  return tabs.flatMap((tab) => {
    const ref = parseScopedThreadKey(tab.threadKey);
    if (ref === null) return [tab.id];
    if (tab.kind === "panel") {
      const { surfaces } = selectThreadRightPanelState(panels, ref);
      return surfaces.some((surface) => surface.id === tab.surfaceId) ? [] : [tab.id];
    }
    if (!tab.draft || tab.id === routedId || readThreadShell(ref) !== null) return [];
    const draftExists = Object.values(drafts).some(
      (entry) => entry.environmentId === ref.environmentId && entry.threadId === ref.threadId,
    );
    return draftExists ? [] : [tab.id];
  });
}

function ChatTab({
  tab,
  active,
  main,
  panes,
  onSplit,
  onMoveOver,
  onActivate,
  onClose,
  onCloseOthers,
  onCloseToRight,
}: {
  readonly tab: Extract<WorkspaceTab, { kind: "chat" }>;
  readonly active: boolean;
  /** The route shows this thread: its chat, or one of its panel tabs. */
  readonly main: boolean;
  readonly panes: number;
  readonly onSplit: (direction: SplitDirection) => void;
  readonly onMoveOver: () => void;
  readonly onActivate: () => void;
  readonly onClose: () => void;
  readonly onCloseOthers: () => void;
  readonly onCloseToRight: () => void;
}) {
  const gt = useGT();
  const ref = parseScopedThreadKey(tab.threadKey)!;
  const thread = useQuietThreadShell(ref);
  const draft = useComposerDraftStore((store) => store.getDraftThreadByRef(ref));
  const projectId = thread?.projectId ?? draft?.projectId ?? null;
  const project = useProject(
    projectId === null ? null : scopeProjectRef(ref.environmentId, projectId),
  );
  const visitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[tab.threadKey]);
  const settled = thread === null ? null : thread.settledOverride === "settled";
  const closesOnSettle = tab.closesOnSettle === true;
  const pinned = tab.pinned === true;
  const closeSettled = useEffectEvent(onClose);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- threads are also settled by the server and other devices, and the persisted tab store must follow
  useEffect(() => {
    if (settled === null) return;
    const { setClosesOnSettle } = useWorkspaceTabsStore.getState();
    if (!settled) {
      if (!closesOnSettle) setClosesOnSettle(tab.id, true);
    } else if (closesOnSettle) {
      if (pinned) setClosesOnSettle(tab.id, false);
      // Closing it now would open a neighbour, before the sidebar can go to its next thread.
      else if (!main) closeSettled();
    }
  }, [closesOnSettle, main, pinned, settled, tab.id]);
  const hiddenKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);
  const hidingAnywhere = useAnyEnvironmentHiding();
  // The tag filter must not leak a title it hides, nor one it cannot judge.
  if (
    (!active || panes > 1) &&
    (hiddenKeys.has(shellThreadKey(ref)) || (hidingAnywhere && !thread && !draft))
  )
    return null;

  const status =
    thread === null
      ? null
      : resolveSidebarThreadStatus(thread, visitedAt ?? thread.lastVisitedAt ?? undefined, null, gt)
          .topStatus;
  const title = thread?.title ?? (tab.title || gt`New thread`);
  const keep = () => useWorkspaceTabsStore.getState().keepTab(tab.id);
  return (
    <TabFrame
      id={tab.id}
      title={title}
      state={status?.label}
      active={active}
      pinned={tab.pinned === true}
      detail={tab.preview ? gt`Double-click to keep open` : undefined}
      onKeep={tab.preview ? keep : undefined}
      onActivate={onActivate}
      onClose={onClose}
      icon={
        status ? (
          <TopStatusIcon icon={status.icon} className={cn("size-3.5", status.className)} />
        ) : tab.pinned ? (
          <PinIcon className="size-3.5 shrink-0" />
        ) : project ? (
          <ProjectFavicon project={project} className="size-3.5 shrink-0" />
        ) : (
          <MessageSquareIcon className="size-3.5 shrink-0" />
        )
      }
      menu={
        <>
          {panes < MAX_PANES ? <SplitMenuItems onSplit={onSplit} /> : null}
          <MoveOverItem panes={panes} onClick={onMoveOver} />
          <MenuSeparator />
          {tab.preview ? (
            <MenuItem onClick={keep}>
              <T>Keep open</T>
            </MenuItem>
          ) : null}
          <MenuItem onClick={() => useWorkspaceTabsStore.getState().togglePinned(tab.id)}>
            {tab.pinned ? <T>Unpin tab</T> : <T>Pin tab</T>}
          </MenuItem>
          <MenuItem onClick={onClose}>
            <T>Close tab</T>
          </MenuItem>
          <MenuItem onClick={onCloseOthers}>
            <T>Close other chats</T>
          </MenuItem>
          <MenuItem onClick={onCloseToRight}>
            <T>Close chats to the right</T>
          </MenuItem>
        </>
      }
    />
  );
}

function SplitMenuItems({ onSplit }: { readonly onSplit: (direction: SplitDirection) => void }) {
  return (
    <>
      <MenuItem onClick={() => onSplit("right")}>
        <SquareSplitHorizontal />
        <T>Split right</T>
      </MenuItem>
      <MenuItem onClick={() => onSplit("down")}>
        <SquareSplitVertical />
        <T>Split down</T>
      </MenuItem>
    </>
  );
}

function MoveOverItem({
  panes,
  onClick,
}: {
  readonly panes: number;
  readonly onClick: () => void;
}) {
  if (panes === 1) return null;
  return (
    <MenuItem onClick={onClick}>
      {panes === 2 ? <T>Move to the other side</T> : <T>Move to the next split</T>}
    </MenuItem>
  );
}

function PanelTab({
  tab,
  active,
  panes,
  onMoveOver,
  onActivate,
}: {
  readonly tab: Extract<WorkspaceTab, { kind: "panel" }>;
  readonly active: boolean;
  readonly panes: number;
  readonly onMoveOver: () => void;
  readonly onActivate: () => void;
}) {
  const ref = parseScopedThreadKey(tab.threadKey)!;
  const { labels, titleOf } = useSurfaceTitles(ref);
  const { closeSurface } = useRightPanelSurfaceClose({
    threadRef: ref,
    terminalLabelsById: labels,
  });
  const surface = useThreadSurfaces(ref).find((entry) => entry.id === tab.surfaceId);
  const thread = useQuietThreadShell(ref);
  const hiddenKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);
  if (!surface || !isTabSurface(surface)) return null;
  if (!active && hiddenKeys.has(shellThreadKey(ref))) return null;
  const Icon = SURFACE_ICONS[surface.kind];
  const moveToSidePanel = () => {
    useWorkspaceTabsStore.getState().closeTabs([tab.id]);
    if (!active) return;
    useWorkspaceTabsStore.setState(({ panelViews }) => ({
      panelViews: panelViews.filter((view) => view.threadKey !== tab.threadKey),
    }));
    useRightPanelStore.getState().setMaximized(ref, false);
  };
  return (
    <TabFrame
      id={tab.id}
      title={titleOf(surface)}
      state={undefined}
      detail={thread?.title}
      active={active}
      onActivate={onActivate}
      onClose={() => closeSurface(surface)}
      icon={<Icon className="size-3.5 shrink-0" />}
      menu={
        <>
          <MoveOverItem panes={panes} onClick={onMoveOver} />
          <MenuItem onClick={moveToSidePanel}>
            <T>Move to side panel</T>
          </MenuItem>
          <MenuItem onClick={() => closeSurface(surface)}>
            <T>Close tab</T>
          </MenuItem>
        </>
      }
    />
  );
}

function TabFrame({
  id,
  title,
  state,
  detail,
  active,
  pinned = false,
  icon,
  menu,
  onKeep,
  onActivate,
  onClose,
}: {
  readonly id: string;
  readonly title: string;
  /** What the icon says, for a screen reader. */
  readonly state: string | undefined;
  /** The chat a panel tab belongs to, or how to keep a preview. */
  readonly detail?: string | undefined;
  readonly active: boolean;
  /** Smaller, and without a close button to hit by accident. */
  readonly pinned?: boolean;
  readonly icon: ReactNode;
  readonly menu: ReactNode;
  /** Set for a preview, which a double-click turns into a lasting tab. */
  readonly onKeep?: (() => void) | undefined;
  readonly onActivate: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { listeners, node, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const dragPoint = useTabDragPoint(node, isDragging);
  const attach = (node: HTMLElement | null) => {
    setNodeRef(node);
    if (active) scrollIntoView(node);
  };
  const number = use(TabNumbersContext).indexOf(id) + 1;
  const [menuPoint, setMenuPoint] = useState({ x: 0, y: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const openMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    // The keyboard menu key reports no pointer position.
    setMenuPoint(
      event.clientX === 0 && event.clientY === 0
        ? { x: bounds.left, y: bounds.bottom }
        : { x: event.clientX, y: event.clientY },
    );
    setMenuOpen(true);
  };
  return (
    <>
      {/* The menu stays outside the tab: React would bubble its events there and start a drag. */}
      <div
        {...listeners}
        ref={attach}
        style={{ transform: DragCSS.Translate.toString(transform), transition }}
        data-active-workspace-tab={active}
        data-workspace-tab={id}
        className={cn(
          "group/tab relative isolate flex h-7 min-w-0 shrink-0 cursor-pointer items-center gap-1 rounded-md pr-2.5 pl-1.5 text-xs",
          pinned ? "max-w-28" : "max-w-48",
          active
            ? "bg-accent text-foreground in-data-side-unused:bg-accent/50 in-data-side-unused:text-muted-foreground forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-solid"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
          isDragging && "z-10 bg-background text-foreground shadow-md hover:bg-background",
          dragPoint && "opacity-50",
        )}
        onMouseDown={(event) => {
          if (event.button === 1) event.preventDefault();
        }}
        onAuxClick={(event) => {
          if (event.button !== 1 || pinned) return;
          event.preventDefault();
          onClose();
        }}
        onContextMenu={openMenu}
      >
        {pinned ? (
          icon
        ) : (
          <PanelTabCloseButton label={gt`Close ${{ title }}`} onClick={onClose}>
            {icon}
          </PanelTabCloseButton>
        )}
        <SharedTooltipTrigger
          side="bottom"
          render={
            <button
              type="button"
              aria-current={active ? "page" : undefined}
              aria-label={state === undefined ? undefined : `${title}, ${state}`}
              className="flex min-w-0 cursor-pointer items-center before:absolute before:inset-0 before:-z-10 before:rounded-md"
              onClick={onActivate}
              onDoubleClick={onKeep}
            />
          }
          label={detail ? `${title} · ${detail}` : title}
        >
          <span className={cn("truncate", onKeep && "italic")} dir="auto">
            {title}
          </span>
        </SharedTooltipTrigger>
        {number > 0 ? (
          <span className="pointer-events-none absolute start-0.5 rounded-sm bg-background">
            <JumpHintBadge label={`⌃${number}`} />
          </span>
        ) : null}
      </div>
      {dragPoint === null ? null : <DragGhost {...dragPoint} title={title} count={1} />}
      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuPopup
          align="start"
          sideOffset={0}
          anchor={{
            getBoundingClientRect: () => new DOMRect(menuPoint.x, menuPoint.y, 0, 0),
          }}
        >
          {menu}
        </MenuPopup>
      </Menu>
    </>
  );
}

function AddTabMenu({
  threadKey,
  tabs,
  onSplit,
  onShowChat,
  onNewChat,
}: {
  readonly threadKey: string;
  readonly tabs: readonly WorkspaceTab[];
  /** Unset when there is no room for another split. */
  readonly onSplit: ((edge: SplitDirection) => void) | undefined;
  readonly onShowChat: () => void;
  /** Gets the key of the new chat once it is on screen. */
  readonly onNewChat: (threadKey: string) => void;
}) {
  const gt = useGT();
  const ref = parseScopedThreadKey(threadKey);
  const newThread = useHandleNewThread();
  const { launchTerminal } = useThreadTerminalActions(ref);
  const { titleOf } = useSurfaceTitles(ref);
  const panelTabs = useThreadSurfaces(ref).filter(
    (surface): surface is TabSurface =>
      isTabSurface(surface) && !tabs.some((tab) => tab.id === panelTabId(threadKey, surface.id)),
  );
  const openChat = () => {
    onShowChat();
    void startNewThreadFromContext({
      activeDraftThread: newThread.activeDraftThread,
      activeThread: newThread.activeThread ?? undefined,
      defaultProjectRef: newThread.defaultProjectRef,
      handleNewThread: async (project) => {
        const opened = await newThread.handleNewThread(project);
        if (opened)
          onNewChat(scopedThreadKey(scopeThreadRef(project.environmentId, opened.threadId)));
      },
    });
  };
  const openTerminal = () => {
    if (ref === null) return;
    const launched = launchTerminal({
      place: (terminalId) =>
        enterPanelTab(ref, `terminal:${terminalId}`, () =>
          useRightPanelStore.getState().openTerminal(ref, terminalId),
        ),
    });
    if (launched) focusTerminal(ref, launched.terminalId);
  };
  const [open, setOpen] = useState(false);
  const returnFocus = useRef<Element | null>(null);
  const focusOnOpen = (item: HTMLElement | null) => {
    // A redraw while the menu is in use leaves the item reached with the arrows alone.
    if (returnFocus.current && !item?.closest('[role="menu"]')?.contains(document.activeElement))
      item?.focus();
  };
  const shortcut = useNewTabKey(() => {
    returnFocus.current = document.activeElement;
    setOpen(true);
  });
  return (
    <Menu
      open={open}
      onOpenChange={(next, { reason }) => {
        if (next || reason !== "escape-key") returnFocus.current = null;
        setOpen(next);
      }}
    >
      <SharedTooltipTrigger
        side="bottom"
        disabled={open}
        render={
          <MenuTrigger
            render={
              <Button
                aria-label={gt`New tab`}
                className="mb-0.5 ml-1 shrink-0 [-webkit-app-region:no-drag]"
                size="icon-xs"
                variant="ghost-muted"
              />
            }
          />
        }
        label={shortcut ? gt`New tab (${{ shortcut }})` : gt`New tab`}
      >
        <Plus className="size-3.5" />
      </SharedTooltipTrigger>
      <MenuPopup
        align="start"
        side="bottom"
        sideOffset={6}
        // Opened with the key and dismissed, the menu gives the keys back to where they were.
        finalFocus={() =>
          returnFocus.current instanceof HTMLElement ? returnFocus.current : undefined
        }
      >
        {/* Opened with the key, the menu starts on its first item, so Enter opens a chat. */}
        <MenuItem ref={focusOnOpen} onClick={openChat}>
          <MessageSquareIcon />
          <T>New chat</T>
        </MenuItem>
        <MenuItem onClick={openTerminal}>
          <TerminalSquare />
          <T>New terminal</T>
        </MenuItem>
        <MenuItem onClick={() => useWorkspaceTabsStore.setState({ picking: "tab" })}>
          <SearchIcon />
          <T>Open chat…</T>
        </MenuItem>
        {onSplit ? (
          <>
            <MenuSeparator />
            <SplitMenuItems onSplit={onSplit} />
          </>
        ) : null}
        {panelTabs.length > 0 ? (
          <>
            <MenuSeparator />
            <MenuGroup>
              <MenuGroupLabel>
                <T>From the side panel</T>
              </MenuGroupLabel>
              {panelTabs.map((surface) => {
                const Icon = SURFACE_ICONS[surface.kind];
                return (
                  <MenuItem key={surface.id} onClick={() => enterPanelTab(ref!, surface.id)}>
                    <Icon />
                    <span className="max-w-56 truncate">{titleOf(surface)}</span>
                  </MenuItem>
                );
              })}
            </MenuGroup>
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
