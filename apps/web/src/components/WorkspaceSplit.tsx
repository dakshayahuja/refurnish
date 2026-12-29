import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeProjectRef,
} from "@t3tools/client-runtime/environment";
import { threadKey as shellThreadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import {
  ArrowRightLeftIcon,
  MessageSquareIcon,
  SquareSplitHorizontal,
  SquareSplitVertical,
  XIcon,
} from "~/classicIcons";
import { ComposerHandleContext } from "../composerHandleContext";
import { useDiffPanelStore } from "../diffPanelStore";
import { observeResize } from "../lib/observeResize";
import type { SideChatParentPanel } from "../lib/sideChatPane";
import { cn } from "../lib/utils";
import { selectThreadRightPanelState, useRightPanelStore } from "../rightPanelStore";
import { useAnyEnvironmentHiding, useProject, useQuietThreadShell } from "../state/entities";
import { environmentUnreachableAtom } from "../state/presentation";
import { useEnvironmentShellStatus } from "../state/shell";
import { environmentThreadShells, useEnvironmentThread } from "../state/threads";
import { textDirection } from "../textDirection";
import { useThreadPopout } from "../threadPopoutStore";
import { isThreadRouteSnapshotAuthoritative, resolveThreadRouteRenderState } from "../threadRoutes";
import {
  clampSplitSize,
  closeChatTab,
  MIN_SPLIT_SIZE,
  useWorkspaceTabsStore,
  type WorkspaceSplit as Split,
} from "../workspaceTabsStore";
import ChatView from "./ChatView";
import { BackgroundThreadContext } from "./chat/backgroundThread";
import { ProjectFavicon } from "./ProjectFavicon";
import { useThreadTerminalActions } from "./terminal/useThreadTerminalActions";
import { PoppedOutThreadState } from "./ThreadPopoutHost";
import { useOpenThreadFamily, useThreadLoadFailure } from "./ThreadRouteView";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

/** On the split's parent: the width the main chat's window-fixed controls must stay clear of. */
export const SPLIT_WIDTH_PROPERTY = "--workspace-split-width";
// A panel tab opened this soon after a press in the second chat was opened by that press.
const PRESS_OPENS_PANEL_MS = 1500;

/**
 * The second chat: the same chat as anywhere, composer included, embedded as a workflow step's
 * is. The side panel and the terminal drawer belong to the main chat, so whatever needs one
 * makes this chat the main one, which puts the other here.
 */
export function WorkspaceSplit({
  split,
  makesRoom,
  onMakeMain,
}: {
  readonly split: Split;
  /** Set beside the main chat, but below it for now, since the side panel needs the width. */
  readonly makesRoom: boolean;
  readonly onMakeMain: () => void;
}) {
  const gt = useGT();
  const threadRef = parseScopedThreadKey(split.threadKey);
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const sideBySide = split.direction === "right" && !makesRoom;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the pane, since the main chat's controls are fixed to the window's edge
  useEffect(() => {
    const parent = pane?.parentElement;
    if (!pane || !parent) return;
    const measure = () =>
      parent.style.setProperty(SPLIT_WIDTH_PROPERTY, sideBySide ? `${pane.offsetWidth}px` : "0px");
    measure();
    const stop = observeResize(pane, measure);
    return () => {
      stop();
      parent.style.removeProperty(SPLIT_WIDTH_PROPERTY);
    };
  }, [pane, sideBySide]);
  if (threadRef === null) return null;
  return (
    <section
      ref={setPane}
      aria-label={gt`Second chat`}
      data-workspace-split={sideBySide ? "right" : "down"}
      style={{ flexBasis: `${split.size}%` }}
      className={cn(
        "relative flex min-h-0 min-w-0 shrink-0 grow-0 flex-col border-border bg-background",
        sideBySide ? "border-s" : "border-t",
      )}
    >
      <SplitHandle size={split.size} sideBySide={sideBySide} />
      <SplitHeader
        threadRef={threadRef}
        sideBySide={sideBySide}
        makesRoom={makesRoom}
        onMakeMain={onMakeMain}
      />
      <SplitChat threadRef={threadRef} onMakeMain={onMakeMain} />
    </section>
  );
}

function SplitHeader({
  threadRef,
  sideBySide,
  makesRoom,
  onMakeMain,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly sideBySide: boolean;
  readonly makesRoom: boolean;
  readonly onMakeMain: () => void;
}) {
  const gt = useGT();
  const thread = useQuietThreadShell(threadRef);
  const project = useProject(
    thread === null ? null : scopeProjectRef(threadRef.environmentId, thread.projectId),
  );
  const title = thread?.title ?? "";
  const changeSplit = useWorkspaceTabsStore((state) => state.changeSplit);
  const closeSplit = useWorkspaceTabsStore((state) => state.closeSplit);
  return (
    <header className="flex h-10 shrink-0 items-center gap-0.5 ps-(--workspace-gutter-start) pe-2">
      {project ? (
        <ProjectFavicon project={project} className="size-4 shrink-0" />
      ) : (
        <MessageSquareIcon className="size-4 shrink-0" />
      )}
      <h2 className="min-w-0 flex-1 truncate ps-2 text-sm font-medium" dir={textDirection(title)}>
        {title}
      </h2>
      <HeaderButton label={gt`Swap the two chats`} onClick={onMakeMain}>
        <ArrowRightLeftIcon className={sideBySide ? undefined : "rotate-90"} />
      </HeaderButton>
      {makesRoom ? null : (
        <HeaderButton
          label={sideBySide ? gt`Move below` : gt`Move to the right`}
          onClick={() => changeSplit({ direction: sideBySide ? "down" : "right" })}
        >
          {sideBySide ? <SquareSplitVertical /> : <SquareSplitHorizontal />}
        </HeaderButton>
      )}
      <HeaderButton label={gt`Close split`} onClick={closeSplit}>
        <XIcon />
      </HeaderButton>
    </header>
  );
}

function HeaderButton({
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

function SplitChat({
  threadRef,
  onMakeMain,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onMakeMain: () => void;
}) {
  const key = scopedThreadKey(threadRef);
  const shell = useQuietThreadShell(threadRef);
  const bootstrapComplete = isThreadRouteSnapshotAuthoritative(
    useEnvironmentShellStatus(threadRef.environmentId),
  );
  // The shell leaves older settled chats out, so the chat's own detail says whether it exists.
  const unlistedDetail = useEnvironmentThread(
    shell === null ? threadRef.environmentId : null,
    shell === null ? threadRef.threadId : null,
  );
  useOpenThreadFamily(threadRef, bootstrapComplete && shell === null);
  const environmentUnreachable = useAtomValue(environmentUnreachableAtom(threadRef.environmentId));
  const renderState = resolveThreadRouteRenderState({
    bootstrapComplete,
    serverThreadExists: shell !== null,
    serverThreadDeleted: shell?.deletedAt != null,
    unlistedThreadDetail: unlistedDetail,
    draftThreadExists: false,
    environmentUnreachable,
  });
  const loadFailure = useThreadLoadFailure(
    shell === null ? threadRef : null,
    renderState,
    unlistedDetail.error,
  );
  const poppedOut = useThreadPopout(threadRef) !== undefined;
  // The tag filter must not show a chat it hides, nor one it cannot judge.
  const hidden = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom).has(
    shellThreadKey(threadRef),
  );
  const hiding = useAnyEnvironmentHiding();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ends the split in the persisted tab store once its chat is archived or deleted
  useEffect(() => {
    if (renderState !== "missing") return;
    const ref = parseScopedThreadKey(key);
    if (ref !== null) closeChatTab(ref);
    useWorkspaceTabsStore.getState().closeSplit();
  }, [key, renderState]);

  const terminal = useThreadTerminalActions(threadRef);
  const panel: SideChatParentPanel = {
    hostRef: threadRef,
    openToolDiff: (target) => {
      useDiffPanelStore.getState().selectToolCall(threadRef, target);
      useRightPanelStore.getState().open(threadRef, "diff");
      onMakeMain();
    },
    runShellCommand: (command) => {
      const launched = terminal.launchTerminal({
        place: (terminalId) => useRightPanelStore.getState().openTerminal(threadRef, terminalId),
      });
      if (launched === null) return;
      void launched.result.then((opened) => {
        if (opened._tag === "Success") {
          void terminal.writeToTerminal(launched.terminalId, `${command}\r`);
        }
      });
      onMakeMain();
    },
  };

  const pressedAt = useRef(Number.NEGATIVE_INFINITY);
  const makeMain = useEffectEvent(onMakeMain);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the right panel store, where file, browser and subagent links open their tab
  useEffect(() => {
    pressedAt.current = Number.NEGATIVE_INFINITY;
    const ref = parseScopedThreadKey(key);
    return useRightPanelStore.subscribe((state, before) => {
      const panelNow = selectThreadRightPanelState(state.byThreadKey, ref);
      if (
        panelNow.isOpen &&
        panelNow !== selectThreadRightPanelState(before.byThreadKey, ref) &&
        performance.now() - pressedAt.current < PRESS_OPENS_PANEL_MS
      ) {
        makeMain();
      }
    });
  }, [key]);

  return (
    // The attribute is how the embedded chat knows the keyboard is meant for it.
    <div
      data-side-chat-pane={threadRef.threadId}
      className="flex min-h-0 flex-1 flex-col"
      onPointerDownCapture={() => {
        pressedAt.current = performance.now();
      }}
    >
      {poppedOut ? (
        <PoppedOutThreadState threadRef={threadRef} />
      ) : hidden || (hiding && shell === null) ? (
        <SplitNote>
          <T>The tag filter hides this chat</T>
        </SplitNote>
      ) : renderState === "unreachable" ? (
        <SplitNote>
          <T>This thread is on an environment this app is not connected to.</T>
        </SplitNote>
      ) : loadFailure !== null ? (
        <SplitNote>
          <T>Could not load this thread</T>
        </SplitNote>
      ) : renderState === "ready" || shell !== null ? (
        <BackgroundThreadContext value>
          <ComposerHandleContext value={null}>
            <ChatView
              environmentId={threadRef.environmentId}
              threadId={threadRef.threadId}
              routeKind="server"
              embedded={panel}
            />
          </ComposerHandleContext>
        </BackgroundThreadContext>
      ) : null}
    </div>
  );
}

function SplitNote({ children }: { readonly children: ReactNode }) {
  return (
    <p role="status" className="p-4 text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** On the pane's own edge: over the main chat's header it would drag the window instead. */
function SplitHandle({
  size,
  sideBySide,
}: {
  readonly size: number;
  readonly sideBySide: boolean;
}) {
  const gt = useGT();
  const changeSplit = useWorkspaceTabsStore((state) => state.changeSplit);
  // The drag sizes the pane itself; the store, which is saved, takes the size on release.
  const dragged = useRef<number | null>(null);
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const pane = event.currentTarget.parentElement!;
    const area = pane.parentElement!.getBoundingClientRect();
    dragged.current = clampSplitSize(
      sideBySide
        ? ((area.right - event.clientX) / area.width) * 100
        : ((area.bottom - event.clientY) / area.height) * 100,
    );
    pane.style.flexBasis = `${dragged.current}%`;
  };
  const onRelease = () => {
    if (dragged.current !== null) changeSplit({ size: dragged.current });
    dragged.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: 5, ArrowUp: 5, ArrowRight: -5, ArrowDown: -5 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    changeSplit({ size: size + step });
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={gt`Resize the two chats`}
      aria-orientation={sideBySide ? "vertical" : "horizontal"}
      aria-valuenow={Math.round(size)}
      aria-valuemin={MIN_SPLIT_SIZE}
      aria-valuemax={100 - MIN_SPLIT_SIZE}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onRelease}
      onDoubleClick={() => changeSplit({ size: 50 })}
      onKeyDown={onKeyDown}
      className={cn(
        "absolute z-20 touch-none outline-none select-none hover:bg-border focus-visible:bg-ring active:bg-ring",
        sideBySide
          ? "inset-y-0 start-0 w-1 cursor-col-resize"
          : "inset-x-0 top-0 h-1 cursor-row-resize",
      )}
    />
  );
}
