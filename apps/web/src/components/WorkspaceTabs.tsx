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
import type { ScopedThreadRef } from "@t3tools/contracts";
import { resolveTerminalSessionLabel } from "@t3tools/shared/terminalLabelsCopy";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import {
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  FileDiff,
  Files,
  Globe2,
  MessageSquareIcon,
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
  sideOf,
  sideTabs,
  isSecond,
  chatTabId,
  type SplitDirection,
  type WorkspaceSplit as WorkspaceSplitState,
  useWorkspaceTabsStore,
  type WorkspaceTab,
} from "../workspaceTabsStore";
import {
  BackgroundThreadContext,
  CloseChatTabContext,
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
import { type SideDrop, SideDropArea, SplitDropArea } from "./SplitDropArea";
import { DragGhost } from "./chat/ThreadContextDragGhost";
import { TabDropSpot, useTabDragPoint } from "./TabDropSpot";
import { TabNumbersContext, useTabJumpKeys } from "./tabJumpKeys";
import { SPLIT_TOP_PROPERTY, SPLIT_WIDTH_PROPERTY, WorkspaceSplit } from "./WorkspaceSplit";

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
const CONTENT_STYLE = {
  "--workspace-topbar-height": "40px",
  "--workspace-controls-top": "calc(env(titlebar-area-y, 0px) + var(--workspace-tabs-height))",
  "--workspace-titlebar-content-left": "var(--workspace-gutter-start)",
  "--workspace-native-controls-inset": "0px",
} as CSSProperties;
// The first side's panel controls are fixed to the window's right edge, where the second side is.
const BESIDE_SPLIT_STYLE = {
  ...CONTENT_STYLE,
  "--workspace-controls-right": `calc(var(--workspace-window-controls-right) + var(${SPLIT_WIDTH_PROPERTY}, 0px))`,
} as CSSProperties;
const SECOND_CHAT_STYLE = {
  ...CONTENT_STYLE,
  "--workspace-controls-top": `calc(var(${SPLIT_TOP_PROPERTY}, 0px) + var(--workspace-tabs-height))`,
  "--workspace-controls-right": "var(--workspace-window-controls-right)",
} as CSSProperties;
const OUTER_STYLE = {
  "--workspace-tabs-height": STRIP_HEIGHT,
  "--workspace-window-controls-right": "var(--workspace-controls-right)",
} as CSSProperties;

// Narrower than this, two chats and a side panel do not fit in a row.
const THREE_COLUMNS_WIDTH = 1500;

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

/** What one side of the workspace shows. */
export interface WorkspaceSide {
  readonly target: ThreadRouteTarget;
  /** The route names this chat. It names the one on the side in use. */
  readonly routed: boolean;
  /** There are two sides. */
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

/** One side's composer ref, which also sets the whole app's while it is `shared`. */
function sideComposer() {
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

/** Composers for both sides. The sidebar and the search reach the one in use. */
function useSideComposers(secondUsed: boolean) {
  const app = useComposerHandleContext();
  const [sides] = useState(() => ({ first: sideComposer(), second: sideComposer() }));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- points the app's composer ref at the side in use
  useLayoutEffect(() => {
    sides.first.share(secondUsed ? null : app);
    sides.second.share(secondUsed ? app : null);
  }, [app, secondUsed, sides]);
  return sides;
}

/** Takes the focus from the other side, so that typing goes to the one in use. */
function releaseFocus(body: HTMLElement | null, second: boolean) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !body?.contains(focused)) return;
  if ((focused.closest("[data-workspace-split]") !== null) !== second) focused.blur();
}

/** What the tabs do. `threadKey` is the chat the route names. */
function useTabActions(threadKey: string | null, body: HTMLElement | null) {
  const navigate = useNavigate();
  const background = use(BackgroundThreadContext);
  const goTo = async (key: string, replace = false) => {
    const route = workspaceChatRoute(key);
    if (route !== null && key !== threadKey) await navigate({ ...route, replace });
  };
  const takeSide = (second: boolean) => {
    const state = useWorkspaceTabsStore.getState();
    if (state.split === null || state.secondUsed === second || background) return;
    useWorkspaceTabsStore.setState({ secondUsed: second });
    releaseFocus(body, second);
    const shown = shownTab(state, second);
    if (shown) void goTo(shown.threadKey, true);
  };
  const activate = (tab: WorkspaceTab) => {
    const store = useWorkspaceTabsStore.getState();
    const isNew = shownTab(store, isSecond(tab))?.id !== tab.id;
    useWorkspaceTabsStore.setState({ secondUsed: store.split !== null && isSecond(tab) });
    releaseFocus(body, isSecond(tab));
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
    const { closeChats } = state;
    const stays = (tab: WorkspaceTab) => !ids.includes(tab.id);
    /** What a side shows once these tabs are closed: for the one on screen, its neighbour. */
    const after = (second: boolean) => {
      const shown = shownTab(state, second);
      if (shown === undefined || stays(shown)) return shown;
      const tabs = sideTabs(state.tabs, second);
      return tabs.slice(tabs.indexOf(shown)).find(stays) ?? tabs.findLast(stays);
    };
    const used = after(state.secondUsed);
    const other = after(!state.secondUsed);
    if (used === undefined && other !== undefined) {
      // The side goes with its tab. The route leaves first, so its chat does not move over.
      void activate(other).then(() => closeChats(ids));
      return;
    }
    closeChats(ids);
    if (other !== undefined) revealTab(other);
    if (used === undefined) void navigate({ to: "/" });
    else if (used !== shownTab(state, state.secondUsed)) void activate(used);
  };
  /** Shows a tab on the other side, before another tab or last. */
  const moveOver = (tab: WorkspaceTab, beforeId: string | null = null) => {
    revealTab(tab);
    useWorkspaceTabsStore.getState().moveToSide(tab.id, !isSecond(tab), beforeId);
    const left = shownTab(useWorkspaceTabsStore.getState(), isSecond(tab));
    if (left !== undefined && left.threadKey !== tab.threadKey) revealTab(left);
    void goTo(tab.threadKey);
  };
  return { takeSide, activate, close, goTo, moveOver };
}
type TabActions = ReturnType<typeof useTabActions>;

/**
 * Chats, and panel tabs such as terminals, as tabs over the thread. A split has two sides, each with
 * its own tabs and one of them on screen. A tab only points: each click shows its thread in its
 * side's ChatView, and a panel tab fills that side with the thread's panel, so nothing runs or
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
  const savedSplit = useWorkspaceTabsStore((state) => state.split);
  const split = shown ? savedSplit : null;
  const routedSecond = useWorkspaceTabsStore(
    (state) => split !== null && threadKey !== null && sideOf(state, threadKey),
  );
  const otherKey = useWorkspaceTabsStore((state) =>
    split === null ? null : (shownTab(state, !routedSecond)?.threadKey ?? null),
  );
  const otherTarget = useChatTarget(otherKey);
  const firstKey = routedSecond ? otherKey : threadKey;
  const secondKey = routedSecond ? threadKey : otherKey;
  // A route not recorded yet already decides which side is in use, before its chat takes the focus.
  const secondUsed = useWorkspaceTabsStore((state) =>
    state.main?.threadKey === threadKey ? split !== null && state.secondUsed : routedSecond,
  );
  const firstPanelTab = usePanelTabShown(firstKey) !== null;
  const secondPanelTab = usePanelTabShown(secondKey) !== null;
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the workspace, whose width the window and the sidebar both change
  useEffect(() => {
    if (body === null) return;
    const measure = () => setNarrow(body.offsetWidth < THREE_COLUMNS_WIDTH);
    measure();
    return observeResize(body, measure);
  }, [body]);
  const sidePanelOpen = useRightPanelStore((state) =>
    [firstPanelTab ? null : firstKey, secondPanelTab ? null : secondKey].some(
      (key) =>
        key !== null &&
        selectThreadRightPanelState(state.byThreadKey, parseScopedThreadKey(key)).isOpen,
    ),
  );
  // The second side makes room below for as long as a side panel is open.
  const makesRoom = narrow && sidePanelOpen && split?.direction === "right";
  const direction = makesRoom ? "down" : split?.direction;
  const background = use(BackgroundThreadContext);
  const composers = useSideComposers(secondUsed);
  const actions = useTabActions(threadKey, body);
  const { takeSide } = actions;
  const takeSideOf = useEffectEvent((slot: Element) =>
    takeSide(slot.closest("[data-workspace-split]") !== null),
  );
  const isSplit = split !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a browser page is drawn outside both chats, so its focus is only heard on the document
  useEffect(() => {
    if (body === null || !isSplit) return;
    const onFocusIn = () => {
      const page = document.activeElement?.closest<HTMLElement>("[data-preview-viewport]");
      const tabId = page?.dataset.previewViewport;
      if (tabId === undefined) return;
      const slot = body.querySelector(`[data-browser-surface-slot="${CSS.escape(tabId)}"]`);
      if (slot) takeSideOf(slot);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [body, isSplit]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records which chat the route shows in the tab store, whose side comes into use
  useLayoutEffect(() => {
    if (threadKey === null) return;
    const before = useWorkspaceTabsStore.getState().secondUsed;
    useWorkspaceTabsStore.getState().showMain({ threadKey, draft });
    const after = useWorkspaceTabsStore.getState().secondUsed;
    const ref = parseScopedThreadKey(threadKey);
    if (before === after || ref === null) return;
    // Its chat may have been on screen already, and then does not take the focus by itself.
    releaseFocus(body, after);
    restoreFocusOnThreadReenter(ref, document);
  }, [body, draft, threadKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- gives the threads that left the screen their panels back, in the right panel's external store
  useEffect(() => {
    if (!shown) return;
    for (const view of useWorkspaceTabsStore.getState().panelViews)
      if (view.threadKey !== firstKey && view.threadKey !== secondKey)
        leavePanelTab(view.threadKey);
  }, [firstKey, secondKey, shown]);

  const strip = (second: boolean, key: string) => (
    <WorkspaceTabStrip
      second={second}
      threadKey={key}
      // Only the chat the route names is recorded from here.
      routed={routedSecond === second ? { draft } : null}
      split={split}
      makesRoom={makesRoom}
      actions={actions}
    />
  );
  const chat = (second: boolean, key: string | null, sideTarget: ThreadRouteTarget) => (
    <SecondChatContext value={routedSecond !== second}>
      <CloseChatTabContext
        value={shown && key !== null ? () => actions.close([chatTabId(key)]) : null}
      >
        <ComposerHandleContext value={(second ? composers.second : composers.first).ref}>
          {children({ target: sideTarget, routed: routedSecond === second, beside: isSplit })}
        </ComposerHandleContext>
      </CloseChatTabContext>
    </SecondChatContext>
  );
  const firstTarget = routedSecond ? otherTarget : target;
  const secondTarget = routedSecond ? target : otherTarget;
  return (
    <div
      ref={setBody}
      className={
        shown
          ? cn(
              "flex min-h-0 min-w-0 flex-1",
              direction !== "right" && "flex-col",
              // One above the other, each message box gets half the room to grow.
              direction === "down" && "[--composer-room:20dvh]",
            )
          : "contents"
      }
      style={shown ? OUTER_STYLE : undefined}
    >
      <div
        className={shown ? "flex min-h-0 min-w-0 flex-1 flex-col" : "contents"}
        onPointerDownCapture={() => takeSide(false)}
        onFocusCapture={() => takeSide(false)}
      >
        <BackgroundThreadContext value={background || secondUsed}>
          {shown && firstKey !== null ? strip(false, firstKey) : null}
          <div
            style={shown ? (split ? BESIDE_SPLIT_STYLE : CONTENT_STYLE) : undefined}
            className={shown ? cn(CONTENT_CLASS, firstPanelTab && PANEL_TAB_CLASS) : "contents"}
          >
            {firstTarget === null ? null : chat(false, firstKey, firstTarget)}
          </div>
        </BackgroundThreadContext>
      </div>
      {split !== null && secondKey !== null && secondTarget !== null ? (
        <WorkspaceSplit
          split={split}
          sideBySide={direction === "right"}
          onUse={() => takeSide(true)}
        >
          <BackgroundThreadContext value={background || !secondUsed}>
            {strip(true, secondKey)}
            <div
              style={SECOND_CHAT_STYLE}
              className={cn(
                CONTENT_CLASS,
                secondPanelTab && PANEL_TAB_CLASS,
                // Its header is not the window's title bar.
                "[&_.drag-region]:[-webkit-app-region:no-drag]",
              )}
            >
              {chat(true, secondKey, secondTarget)}
            </div>
          </BackgroundThreadContext>
        </WorkspaceSplit>
      ) : null}
      {shown ? <ChatPicker threadKey={threadKey} actions={actions} /> : null}
    </div>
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
  second,
  threadKey,
  routed,
  split,
  makesRoom,
  actions,
}: {
  readonly second: boolean;
  /** The chat its side shows. */
  readonly threadKey: string;
  /** Set when the route names that chat. */
  readonly routed: { readonly draft: boolean } | null;
  readonly split: WorkspaceSplitState | null;
  /** The second side is below for now, whatever the split's direction says. */
  readonly makesRoom: boolean;
  readonly actions: TabActions;
}) {
  const gt = useGT();
  const allTabs = useWorkspaceTabsStore((state) => state.tabs);
  const tabs = sideTabs(allTabs, second);
  const shownSurface = usePanelTabShown(threadKey);
  const activeId =
    shownSurface === null ? chatTabId(threadKey) : panelTabId(threadKey, shownSurface);
  const title = useQuietThreadShell(parseScopedThreadKey(threadKey))?.title ?? "";
  const isRouted = routed !== null;
  const unused = use(BackgroundThreadContext) && split !== null;
  const draft = routed?.draft === true;
  const gone = useGoneTabIds(tabs, isRouted ? activeId : null);
  // A press that moves less than this still counts as a click.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [strip, setStrip] = useState<HTMLElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the open tab in sight when the window or the other side takes room from the strip
  useEffect(() => {
    if (strip === null) return;
    return observeResize(strip, () =>
      scrollIntoView(strip.querySelector('[data-active-workspace-tab="true"]')),
    );
  }, [strip]);
  // Where the workspace is, while a chat's tab is dragged.
  const [dropBounds, setDropBounds] = useState<DOMRect | null>(null);
  const dropEdge = useRef<SplitDirection | null>(null);
  // The other side's strip, while a tab of a split is dragged.
  const [otherStrip, setOtherStrip] = useState<HTMLElement | null>(null);
  const sideDrop = useRef<SideDrop | null>(null);
  const splitWith = (tab: Extract<WorkspaceTab, { kind: "chat" }>, direction: SplitDirection) => {
    if (splitWorkspaceChat(tab, direction)) void actions.goTo(tab.threadKey);
  };
  const endDrag = () => {
    setDropBounds(null);
    setOtherStrip(null);
  };
  const onDragStart = ({ active }: DragStartEvent) => {
    dropEdge.current = null;
    sideDrop.current = null;
    if (split !== null) {
      const strips = document.querySelectorAll<HTMLElement>("[data-workspace-tabs]");
      setOtherStrip([...strips].find((entry) => entry !== strip) ?? null);
      return;
    }
    const content = strip?.nextElementSibling;
    if (!content || !tabs.some((tab) => tab.id === active.id && tab.kind === "chat")) return;
    setDropBounds(content.getBoundingClientRect());
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    endDrag();
    const tab = tabs.find((entry) => entry.id === active.id);
    if (sideDrop.current !== null && tab) actions.moveOver(tab, sideDrop.current.beforeId);
    else if (dropEdge.current !== null && tab?.kind === "chat") splitWith(tab, dropEdge.current);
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

  const numbered = useTabJumpKeys(strip, (id) => {
    const tab = tabs.find((entry) => entry.id === id);
    if (tab) void actions.activate(tab);
  });
  /** A project's empty new chat is used again, and may have its tab on the other side. */
  const takeNewChat = (key: string) => {
    const other = sideTabs(useWorkspaceTabsStore.getState().tabs, !second);
    const tab = other.find((entry) => entry.id === chatTabId(key));
    if (tab && other.some((entry) => entry.threadKey !== key)) actions.moveOver(tab);
  };
  const closeOthers = (list: readonly WorkspaceTab[], kept?: WorkspaceTab) =>
    actions.close(
      list
        .filter((entry) => entry.kind === "chat" && entry.pinned !== true && entry !== kept)
        .map((entry) => entry.id),
    );
  // The strip at the window's top is its title bar, and the one in its right corner makes way for
  // the native window buttons.
  const atTop = !second || (split?.direction === "right" && !makesRoom);
  const atRight = second ? atTop : split?.direction !== "right" || makesRoom;

  return (
    <nav
      aria-label={second ? gt`Open tabs of the second chat` : gt`Open tabs`}
      data-workspace-tabs=""
      data-side-unused={unused ? "" : undefined}
      ref={setStrip}
      {...threadContextDropTargetProps()}
      className={cn(
        "relative z-10 flex h-(--workspace-tabs-height) shrink-0 items-end bg-background pr-2 pb-1 pl-2",
        isElectron && atTop && "drag-region pr-3",
        isElectron && atRight && "wco:pr-(--workspace-native-controls-inset)",
        !second && COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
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
            onDragCancel={endDrag}
          >
            <SortableContext
              items={tabs.map((tab) => tab.id)}
              strategy={horizontalListSortingStrategy}
            >
              <TabNumbersContext value={numbered}>
                {tabs.map((tab, index) =>
                  gone.includes(tab.id) ? null : tab.kind === "chat" ? (
                    <ChatTab
                      key={tab.id}
                      tab={tab}
                      active={tab.id === activeId}
                      main={isRouted && tab.threadKey === threadKey}
                      beside={split !== null}
                      onSplit={(direction) => splitWith(tab, direction)}
                      onMoveOver={() => actions.moveOver(tab)}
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
                      onMoveOver={split === null ? undefined : () => actions.moveOver(tab)}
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
        canSplit={split === null}
        onShowChat={() => leavePanelTab(threadKey)}
        onNewChat={takeNewChat}
      />
      {second && split !== null ? <SplitControls split={split} makesRoom={makesRoom} /> : null}
      <TabDropSpot
        second={second}
        strip={strip}
        environmentId={parseScopedThreadKey(threadKey)!.environmentId}
      />
      {dropBounds === null ? null : (
        <SplitDropArea
          bounds={dropBounds}
          onEdge={(edge) => {
            dropEdge.current = edge;
          }}
        />
      )}
      {otherStrip === null ? null : (
        <SideDropArea
          strip={otherStrip}
          onDrop={(drop) => {
            sideDrop.current = drop;
          }}
        />
      )}
    </nav>
  );
}

/** Asks for the chat of a new tab, or for the second one of a split. */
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
      label={picking === "tab" ? gt`Open a chat in a new tab` : gt`Choose the second chat`}
      excludeKeys={[threadKey]}
      onClose={() => useWorkspaceTabsStore.setState({ picking: null })}
      onSelect={(thread) => {
        const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
        const chat = { threadKey: key, title: thread.title };
        const { addChatTab, openSplit } = useWorkspaceTabsStore.getState();
        useWorkspaceTabsStore.setState({ picking: null });
        leavePanelTab(key);
        if (picking === "tab") addChatTab(chat);
        else openSplit(chat, picking);
        void actions.goTo(key);
      }}
    />
  );
}

function SplitControls({
  split,
  makesRoom,
}: {
  readonly split: WorkspaceSplitState;
  readonly makesRoom: boolean;
}) {
  const gt = useGT();
  const changeSplit = useWorkspaceTabsStore((state) => state.changeSplit);
  const closeSplit = useWorkspaceTabsStore((state) => state.closeSplit);
  const sideBySide = split.direction === "right";
  return (
    <div
      role="group"
      aria-label={gt`Split`}
      data-split-controls=""
      className="ms-auto flex shrink-0 items-center gap-0.5 ps-2"
    >
      {makesRoom ? null : (
        <StripButton
          label={sideBySide ? gt`Move below` : gt`Move to the right`}
          onClick={() => changeSplit({ direction: sideBySide ? "down" : "right" })}
        >
          {sideBySide ? <SquareSplitVertical /> : <SquareSplitHorizontal />}
        </StripButton>
      )}
      <StripButton label={gt`Close split`} onClick={closeSplit}>
        <XIcon />
      </StripButton>
    </div>
  );
}

function StripButton({
  label,
  onClick,
  children,
}: {
  readonly label: string;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      side="bottom"
      render={<Button aria-label={label} size="icon-sm" variant="ghost-muted" onClick={onClick} />}
      label={label}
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
  beside,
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
  /** There are two sides. */
  readonly beside: boolean;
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
    (!active || beside) &&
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
          {beside ? <MoveOverItem onClick={onMoveOver} /> : <SplitMenuItems onSplit={onSplit} />}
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

function MoveOverItem({ onClick }: { readonly onClick: () => void }) {
  return (
    <MenuItem onClick={onClick}>
      <T>Move to the other side</T>
    </MenuItem>
  );
}

function PanelTab({
  tab,
  active,
  onMoveOver,
  onActivate,
}: {
  readonly tab: Extract<WorkspaceTab, { kind: "panel" }>;
  readonly active: boolean;
  /** Set when there are two sides. */
  readonly onMoveOver: (() => void) | undefined;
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
          {onMoveOver ? <MoveOverItem onClick={onMoveOver} /> : null}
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
  canSplit,
  onShowChat,
  onNewChat,
}: {
  readonly threadKey: string;
  readonly tabs: readonly WorkspaceTab[];
  readonly canSplit: boolean;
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
        {canSplit ? (
          <>
            <MenuSeparator />
            <SplitMenuItems
              onSplit={(direction) => useWorkspaceTabsStore.setState({ picking: direction })}
            />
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
