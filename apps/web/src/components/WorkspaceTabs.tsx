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
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";

import {
  ArrowRightLeftIcon,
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
import { isElectron } from "../env";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useRightPanelSurfaceClose } from "../hooks/useRightPanelSurfaceClose";
import { startNewThreadFromContext } from "../lib/chatThreadActions";
import { workspaceChatRoute } from "../lib/workspaceChatRoute";
import { focusTerminal } from "../lib/terminalFocus";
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
  shownPanelTab,
  chatTabId,
  type SplitDirection,
  type WorkspaceSplit as WorkspaceSplitState,
  useWorkspaceTabsStore,
  type WorkspaceTab,
} from "../workspaceTabsStore";
import { BackgroundThreadContext, CloseChatTabContext } from "./chat/backgroundThread";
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
import { SplitDropArea } from "./SplitDropArea";
import { TabDropSpot } from "./TabDropSpot";
import { TabNumbersContext, useTabJumpKeys } from "./tabJumpKeys";
import { SPLIT_WIDTH_PROPERTY, WorkspaceSplit } from "./WorkspaceSplit";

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
// The main chat's panel controls are fixed to the window's right edge, where the second chat is.
const BESIDE_SPLIT_STYLE = {
  ...CONTENT_STYLE,
  "--workspace-controls-right": `calc(var(--workspace-window-controls-right) + var(${SPLIT_WIDTH_PROPERTY}, 0px))`,
} as CSSProperties;
const SECOND_CHAT_STYLE = {
  ...CONTENT_STYLE,
  "--workspace-controls-right": "var(--workspace-window-controls-right)",
} as CSSProperties;
const OUTER_STYLE = {
  "--workspace-tabs-height": STRIP_HEIGHT,
  "--workspace-window-controls-right": "var(--workspace-controls-right)",
} as CSSProperties;

// Narrower than this, two chats and a side panel do not fit in a row.
const THREE_COLUMNS_WIDTH = 1500;

const TAB_DRAG_MODIFIERS = [restrictToHorizontalAxis, restrictToFirstScrollableAncestor];

const scrollIntoView = (node: HTMLElement | null) =>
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

/** Shows a chat in the main view, whether it is a thread or an unsent draft. */
function useShowThread() {
  const navigate = useNavigate();
  return (key: string) => {
    const route = workspaceChatRoute(key);
    if (route !== null) void navigate(route);
  };
}

/**
 * Chats, and panel tabs such as terminals, as tabs over the thread, with room for a second chat
 * beside it. A tab only points: each click shows its thread in the main ChatView, and a panel tab
 * fills the main view with that thread's panel, so nothing runs or renders twice.
 */
export function WorkspaceTabs({
  target,
  children,
}: {
  readonly target: ThreadRouteTarget;
  readonly children: ReactNode;
}) {
  const { isMobile } = useSidebarMobile();
  const draftId = target.kind === "draft" ? target.draftId : null;
  const draftKey = useComposerDraftStore((store) => {
    if (draftId === null) return null;
    const draft = store.getDraftSession(draftId) ?? store.getPromotedDraftRedirect(draftId);
    return draft === null ? null : scopedThreadKey(draft);
  });
  const threadKey = target.kind === "server" ? scopedThreadKey(target.threadRef) : draftKey;
  const panelTabShown = usePanelTabShown(threadKey) !== null;
  const shown = !isMobile && threadKey !== null;
  const draft = target.kind === "draft";
  const savedSplit = useWorkspaceTabsStore((state) => state.split);
  // The effect below trades the two chats before paint; until then the second one must not mount
  // the chat the main view already shows.
  const split = shown && savedSplit?.threadKey !== threadKey ? savedSplit : null;
  const strip = useRef<TabStripHandle>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the workspace, whose width the window and the sidebar both change
  useEffect(() => {
    if (body === null) return;
    const measure = () => setNarrow(body.offsetWidth < THREE_COLUMNS_WIDTH);
    measure();
    return observeResize(body, measure);
  }, [body]);
  const splitKey = split?.threadKey ?? null;
  const sidePanelOpen = useRightPanelStore((state) =>
    [panelTabShown ? null : threadKey, splitKey].some(
      (key) =>
        key !== null &&
        selectThreadRightPanelState(state.byThreadKey, parseScopedThreadKey(key)).isOpen,
    ),
  );
  // The second chat makes room below for as long as a side panel is open.
  const makesRoom = narrow && sidePanelOpen && split?.direction === "right";
  const direction = makesRoom ? "down" : split?.direction;
  // The chat last used takes the window's keys. A new second chat takes the focus, and so the keys.
  const [secondUsed, setSecondUsed] = useState(false);
  const secondActive = split !== null && secondUsed;
  const background = use(BackgroundThreadContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a browser page is drawn outside both chats, so its focus is only heard on the document
  useEffect(() => {
    if (body === null || splitKey === null) return;
    const onFocusIn = () => {
      const page = document.activeElement?.closest<HTMLElement>("[data-preview-viewport]");
      const tabId = page?.dataset.previewViewport;
      if (tabId === undefined) return;
      const slot = body.querySelector(`[data-browser-surface-slot="${CSS.escape(tabId)}"]`);
      if (slot) setSecondUsed(slot.closest("[data-workspace-split]") !== null);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [body, splitKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records which chat the route shows in the tab store, which trades places with the second chat
  useLayoutEffect(() => {
    if (threadKey !== null) useWorkspaceTabsStore.getState().showMain({ threadKey, draft });
  }, [draft, threadKey]);
  return (
    <div
      className={shown ? "flex min-h-0 min-w-0 flex-1 flex-col" : "contents"}
      style={shown ? OUTER_STYLE : undefined}
    >
      {shown ? (
        <WorkspaceTabStrip
          ref={strip}
          threadKey={threadKey}
          draft={draft}
          makesRoom={makesRoom}
          body={body}
          onShowMain={() => {
            setSecondUsed(false);
            const focused = document.activeElement;
            if (focused instanceof HTMLElement && focused.closest("[data-workspace-split]"))
              focused.blur();
          }}
        />
      ) : null}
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
      >
        <div
          style={shown ? (split ? BESIDE_SPLIT_STYLE : CONTENT_STYLE) : undefined}
          onPointerDownCapture={() => setSecondUsed(false)}
          onFocusCapture={() => setSecondUsed(false)}
          className={cn(
            shown ? "flex min-h-0 min-w-0 flex-1 flex-col" : "contents",
            // A panel tab has its own tab here, so the panel's tab row and controls would repeat it.
            shown &&
              panelTabShown &&
              "[&_[data-right-panel-tabbar]]:hidden [&_[data-workspace-titlebar-controls]]:hidden",
          )}
        >
          <BackgroundThreadContext value={background || secondActive}>
            <CloseChatTabContext value={shown ? () => strip.current?.closeChat(threadKey) : null}>
              {children}
            </CloseChatTabContext>
          </BackgroundThreadContext>
        </div>
        {split ? (
          <CloseChatTabContext value={() => strip.current?.closeChat(split.threadKey)}>
            <WorkspaceSplit
              split={split}
              sideBySide={direction === "right"}
              active={secondActive}
              onActivate={() => setSecondUsed(true)}
              style={SECOND_CHAT_STYLE}
            />
          </CloseChatTabContext>
        ) : null}
      </div>
    </div>
  );
}

function usePanelTabShown(threadKey: string | null) {
  const view = useWorkspaceTabsStore((state) => state.panelView);
  return useRightPanelStore((state) => {
    const ref = threadKey === null ? null : parseScopedThreadKey(threadKey);
    return ref === null
      ? null
      : shownPanelTab(view, threadKey!, selectThreadRightPanelState(state.byThreadKey, ref));
  });
}

interface TabStripHandle {
  readonly closeChat: (threadKey: string) => void;
}

function WorkspaceTabStrip({
  ref,
  threadKey,
  draft,
  makesRoom,
  body,
  onShowMain,
}: {
  readonly ref: Ref<TabStripHandle>;
  readonly threadKey: string;
  readonly draft: boolean;
  /** The second chat is below for now, whatever its direction says. */
  readonly makesRoom: boolean;
  /** The workspace under the strip. */
  readonly body: HTMLElement | null;
  /** Gives the main chat the keys. */
  readonly onShowMain: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const tabs = useWorkspaceTabsStore((state) => state.tabs);
  const shownSurface = usePanelTabShown(threadKey);
  const activeId =
    shownSurface === null ? chatTabId(threadKey) : panelTabId(threadKey, shownSurface);
  const title = useQuietThreadShell(parseScopedThreadKey(threadKey))?.title ?? "";
  const gone = useGoneTabIds(tabs, activeId);
  const split = useWorkspaceTabsStore((state) => state.split);
  const splitKey = split?.threadKey;
  const picking = useWorkspaceTabsStore((state) => state.picking);
  const showThread = useShowThread();
  // A press that moves less than this still counts as a click.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [strip, setStrip] = useState<HTMLElement | null>(null);
  // Where the workspace is, while a chat's tab is dragged.
  const [dropBounds, setDropBounds] = useState<DOMRect | null>(null);
  const dropEdge = useRef<SplitDirection | null>(null);
  const hiddenKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);
  const splitWith = (tab: Extract<WorkspaceTab, { kind: "chat" }>, direction: SplitDirection) => {
    const { openSplit, recentIds } = useWorkspaceTabsStore.getState();
    const onScreen = tab.threadKey === threadKey;
    // The chat on screen moves over, and the one used before it takes its place.
    const before = tabs
      .filter((entry) => entry.kind === "chat" && entry !== tab && !gone.includes(entry.id))
      .filter((entry) => !hiddenKeys.has(shellThreadKey(parseScopedThreadKey(entry.threadKey)!)))
      .toSorted((a, b) => recentIds.indexOf(b.id) - recentIds.indexOf(a.id))[0]?.threadKey;
    const next = splitKey ?? before;
    if (tab.draft || (onScreen && next === undefined)) {
      useWorkspaceTabsStore.setState({ picking: direction });
      return;
    }
    if (onScreen) leavePanelTab(threadKey);
    openSplit({ threadKey: tab.threadKey, title: tab.title }, direction);
    if (onScreen) showThread(next!);
  };
  const onDragStart = ({ active }: DragStartEvent) => {
    dropEdge.current = null;
    if (body === null || !tabs.some((tab) => tab.id === active.id && tab.kind === "chat")) return;
    setDropBounds(body.getBoundingClientRect());
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDropBounds(null);
    const tab = tabs.find((entry) => entry.id === active.id);
    if (dropEdge.current !== null && tab?.kind === "chat") splitWith(tab, dropEdge.current);
    else if (over) useWorkspaceTabsStore.getState().moveTab(String(active.id), String(over.id));
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records what the route shows in the persisted tab store
  useEffect(() => {
    if (shownSurface !== null) return;
    useWorkspaceTabsStore.getState().showChat({ threadKey, draft, title });
  }, [draft, shownSurface, threadKey, title]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- gives the thread the route left its panel back, in the right panel's external store
  useEffect(() => {
    const view = useWorkspaceTabsStore.getState().panelView;
    if (view !== null && view.threadKey !== threadKey) leavePanelTab();
  }, [threadKey]);
  const dropGone = useEffectEvent(() => {
    const view = useWorkspaceTabsStore.getState().panelView;
    if (view !== null && gone.includes(panelTabId(view.threadKey, view.surfaceId))) leavePanelTab();
    useWorkspaceTabsStore.getState().closeTabs(gone);
  });
  const goneKey = gone.join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops tabs from the persisted tab store once their draft or panel tab no longer exists
  useEffect(() => {
    if (goneKey !== "") dropGone();
  }, [goneKey]);

  const activate = (tab: WorkspaceTab) => {
    onShowMain();
    if (tab.id === activeId) return;
    if (tab.kind === "chat") {
      leavePanelTab(tab.threadKey);
    } else {
      const ref = parseScopedThreadKey(tab.threadKey);
      if (ref === null) return;
      enterPanelTab(ref, tab.surfaceId);
      const surface = selectThreadRightPanelState(
        useRightPanelStore.getState().byThreadKey,
        ref,
      ).surfaces.find((entry) => entry.id === tab.surfaceId);
      if (surface?.kind === "terminal") focusTerminal(ref, surface.activeTerminalId);
    }
    if (tab.threadKey !== threadKey) showThread(tab.threadKey);
  };
  const numbered = useTabJumpKeys(strip, (id) => {
    const tab = tabs.find((entry) => entry.id === id);
    if (tab) activate(tab);
  });
  const closeChats = (closing: readonly WorkspaceTab[]) => {
    const ids = closing.map((tab) => tab.id);
    const index = tabs.findIndex((tab) => tab.id === activeId);
    const stays = (tab: WorkspaceTab) => !ids.includes(tab.id);
    const store = useWorkspaceTabsStore.getState();
    const { closeSplit } = store;
    store.closeChats(ids);
    if (splitKey !== undefined && ids.includes(chatTabId(splitKey))) closeSplit();
    if (!ids.includes(activeId)) return;
    const others = tabs.filter((tab) => stays(tab) && tab.threadKey !== splitKey);
    const next =
      others.find((tab) => tabs.indexOf(tab) > index) ??
      others.at(-1) ??
      // Only the second chat is left, so it takes the whole workspace.
      tabs.find(stays);
    // The closed chat must not trade places with the second one.
    if (next?.threadKey === splitKey) closeSplit();
    if (next) activate(next);
    else void navigate({ to: "/" });
  };
  const othersToClose = (list: readonly WorkspaceTab[], kept?: WorkspaceTab) =>
    list.filter((entry) => entry.kind === "chat" && entry.pinned !== true && entry !== kept);
  useImperativeHandle(ref, () => ({
    closeChat: (key) => closeChats(tabs.filter((tab) => tab.id === chatTabId(key))),
  }));

  return (
    <nav
      aria-label={gt`Open tabs`}
      data-workspace-tabs=""
      ref={setStrip}
      {...threadContextDropTargetProps()}
      className={cn(
        "relative z-10 flex h-(--workspace-tabs-height) shrink-0 items-end bg-background pr-2 pb-1 pl-2",
        isElectron && "drag-region pr-3 wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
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
            onDragCancel={() => setDropBounds(null)}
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
                      main={tab.threadKey === threadKey}
                      beside={tab.threadKey === splitKey}
                      onActivate={() => activate(tab)}
                      onClose={() => closeChats([tab])}
                      onCloseOthers={() => closeChats(othersToClose(tabs, tab))}
                      onCloseToRight={() => closeChats(othersToClose(tabs.slice(index + 1)))}
                    />
                  ) : (
                    <PanelTab
                      key={tab.id}
                      tab={tab}
                      active={tab.id === activeId}
                      onActivate={() => activate(tab)}
                    />
                  ),
                )}
              </TabNumbersContext>
            </SortableContext>
          </DndContext>
        </div>
      </ScrollArea>
      <AddTabMenu threadKey={threadKey} tabs={tabs} onShowChat={() => leavePanelTab(threadKey)} />
      {split === null || splitKey === threadKey ? null : (
        <SplitControls
          split={split}
          makesRoom={makesRoom}
          onSwap={() => {
            leavePanelTab(split.threadKey);
            showThread(split.threadKey);
          }}
        />
      )}
      <TabDropSpot strip={strip} environmentId={parseScopedThreadKey(threadKey)!.environmentId} />
      {dropBounds === null ? null : (
        <SplitDropArea
          bounds={dropBounds}
          onEdge={(edge) => {
            dropEdge.current = edge;
          }}
        />
      )}
      {picking === null ? null : (
        <OpenChatDialog
          label={picking === "tab" ? gt`Open a chat in a new tab` : gt`Choose the second chat`}
          excludeKeys={picking === "tab" ? [threadKey] : [threadKey, splitKey]}
          onClose={() => useWorkspaceTabsStore.setState({ picking: null })}
          onSelect={(thread) => {
            const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
            useWorkspaceTabsStore.setState({ picking: null });
            if (picking === "tab") {
              leavePanelTab(key);
              useWorkspaceTabsStore.getState().addChatTab({ threadKey: key, title: thread.title });
              showThread(key);
            } else {
              useWorkspaceTabsStore
                .getState()
                .openSplit({ threadKey: key, title: thread.title }, picking);
            }
          }}
        />
      )}
    </nav>
  );
}

function SplitControls({
  split,
  makesRoom,
  onSwap,
}: {
  readonly split: WorkspaceSplitState;
  readonly makesRoom: boolean;
  readonly onSwap: () => void;
}) {
  const gt = useGT();
  const changeSplit = useWorkspaceTabsStore((state) => state.changeSplit);
  const closeSplit = useWorkspaceTabsStore((state) => state.closeSplit);
  const sideBySide = split.direction === "right";
  return (
    <div
      role="group"
      aria-label={gt`Split`}
      className="ms-auto flex shrink-0 items-center gap-0.5 ps-2"
    >
      <StripButton label={gt`Swap the two chats`} onClick={onSwap}>
        <ArrowRightLeftIcon className={sideBySide && !makesRoom ? undefined : "rotate-90"} />
      </StripButton>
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
function useGoneTabIds(tabs: readonly WorkspaceTab[], activeId: string): readonly string[] {
  const panels = useRightPanelStore((state) => state.byThreadKey);
  const drafts = useComposerDraftStore((state) => state.draftThreadsByThreadKey);
  return tabs.flatMap((tab) => {
    const ref = parseScopedThreadKey(tab.threadKey);
    if (ref === null) return [tab.id];
    if (tab.kind === "panel") {
      const { surfaces } = selectThreadRightPanelState(panels, ref);
      return surfaces.some((surface) => surface.id === tab.surfaceId) ? [] : [tab.id];
    }
    if (!tab.draft || tab.id === activeId || readThreadShell(ref) !== null) return [];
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
  onActivate,
  onClose,
  onCloseOthers,
  onCloseToRight,
}: {
  readonly tab: Extract<WorkspaceTab, { kind: "chat" }>;
  readonly active: boolean;
  /** The route shows this thread: its chat, or one of its panel tabs. */
  readonly main: boolean;
  /** Shown as the second chat. */
  readonly beside: boolean;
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
  if (!active && (hiddenKeys.has(shellThreadKey(ref)) || (hidingAnywhere && !thread && !draft)))
    return null;

  const status =
    thread === null
      ? null
      : resolveSidebarThreadStatus(thread, visitedAt ?? thread.lastVisitedAt ?? undefined, null, gt)
          .topStatus;
  const title = thread?.title ?? (tab.title || gt`New thread`);
  const keep = () => useWorkspaceTabsStore.getState().keepTab(tab.id);
  // The chat on screen needs a second one to split with, so it asks which.
  const split = (direction: SplitDirection) => {
    if (active || thread === null) useWorkspaceTabsStore.setState({ picking: direction });
    else useWorkspaceTabsStore.getState().openSplit({ threadKey: tab.threadKey, title }, direction);
  };
  return (
    <TabFrame
      id={tab.id}
      title={title}
      state={status?.label}
      active={active}
      beside={beside}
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
          <SplitMenuItems onSplit={split} />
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

function PanelTab({
  tab,
  active,
  onActivate,
}: {
  readonly tab: Extract<WorkspaceTab, { kind: "panel" }>;
  readonly active: boolean;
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
    useWorkspaceTabsStore.setState({ panelView: null });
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
  beside = false,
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
  readonly beside?: boolean;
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
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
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
            ? "bg-accent text-foreground forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-solid"
            : beside
              ? "bg-accent/50 text-foreground"
              : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
          isDragging && "z-10 bg-background text-foreground shadow-md hover:bg-background",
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
  onShowChat,
}: {
  readonly threadKey: string;
  readonly tabs: readonly WorkspaceTab[];
  readonly onShowChat: () => void;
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
      handleNewThread: newThread.handleNewThread,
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
        <MenuSeparator />
        <SplitMenuItems
          onSplit={(direction) => useWorkspaceTabsStore.setState({ picking: direction })}
        />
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
