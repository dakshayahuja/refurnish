import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { threadKey as shellThreadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  use,
  useEffect,
  useRef,
  useState,
} from "react";

import { ComposerHandleContext } from "../composerHandleContext";
import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import { useAnyEnvironmentHiding, useQuietThreadShell } from "../state/entities";
import { environmentUnreachableAtom } from "../state/presentation";
import { useEnvironmentShellStatus } from "../state/shell";
import { environmentThreadShells, useEnvironmentThread } from "../state/threads";
import { useThreadPopout } from "../threadPopoutStore";
import { isThreadRouteSnapshotAuthoritative, resolveThreadRouteRenderState } from "../threadRoutes";
import {
  clampSplitSize,
  closeChatTab,
  MIN_SPLIT_SIZE,
  useWorkspaceTabsStore,
  type WorkspaceSplit as Split,
} from "../workspaceTabsStore";
import type { ChatComposerHandle } from "./chat/ChatComposer";
import ChatView from "./ChatView";
import { BackgroundThreadContext, SecondChatContext } from "./chat/backgroundThread";
import { PoppedOutThreadState } from "./ThreadPopoutHost";
import { useOpenThreadFamily, useThreadLoadFailure } from "./ThreadRouteView";

/** On the split's parent: the width the main chat's window-fixed controls must stay clear of. */
export const SPLIT_WIDTH_PROPERTY = "--workspace-split-width";

/**
 * The second chat: the whole chat, with its own side panel, terminal drawer and thread details,
 * as in a pop-out window. Both chats share this window, so only the one last used (`active`)
 * takes its keys.
 */
export function WorkspaceSplit({
  split,
  sideBySide,
  active,
  onActivate,
  style,
}: {
  readonly split: Split;
  /** Also false when a side panel needs the width a split to the right would take. */
  readonly sideBySide: boolean;
  readonly active: boolean;
  readonly onActivate: () => void;
  readonly style: CSSProperties;
}) {
  const gt = useGT();
  const threadRef = parseScopedThreadKey(split.threadKey);
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const background = use(BackgroundThreadContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the pane, since each chat's controls are fixed to the window's edges
  useEffect(() => {
    const parent = pane?.parentElement;
    if (!pane || !parent) return;
    const measure = () => {
      parent.style.setProperty(SPLIT_WIDTH_PROPERTY, sideBySide ? `${pane.offsetWidth}px` : "0px");
      pane.style.setProperty("--workspace-controls-top", `${pane.getBoundingClientRect().top}px`);
    };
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
      style={{ ...style, flexBasis: `${split.size}%` }}
      onPointerDownCapture={onActivate}
      onFocusCapture={onActivate}
      className={cn(
        // Its header is not the window's title bar: the resize handle lies on it when stacked.
        "relative flex min-h-0 min-w-0 shrink-0 grow-0 flex-col border-border bg-background [&_.drag-region]:[-webkit-app-region:no-drag]",
        sideBySide ? "border-s" : "border-t",
      )}
    >
      <SplitHandle size={split.size} sideBySide={sideBySide} />
      <BackgroundThreadContext value={background || !active}>
        <SecondChatContext value>
          <SplitChat threadRef={threadRef} />
        </SecondChatContext>
      </BackgroundThreadContext>
    </section>
  );
}

function SplitChat({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const composerRef = useRef<ChatComposerHandle | null>(null);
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

  if (poppedOut) return <PoppedOutThreadState threadRef={threadRef} />;
  if (hidden || (hiding && shell === null)) {
    return (
      <SplitNote>
        <T>The tag filter hides this chat</T>
      </SplitNote>
    );
  }
  if (renderState === "unreachable") {
    return (
      <SplitNote>
        <T>This thread is on an environment this app is not connected to.</T>
      </SplitNote>
    );
  }
  if (loadFailure !== null) {
    return (
      <SplitNote>
        <T>Could not load this thread</T>
      </SplitNote>
    );
  }
  if (renderState !== "ready" && shell === null) return null;
  return (
    <ComposerHandleContext value={composerRef}>
      <ChatView
        environmentId={threadRef.environmentId}
        threadId={threadRef.threadId}
        routeKind="server"
      />
    </ComposerHandleContext>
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
        "absolute z-60 touch-none outline-none select-none hover:bg-border focus-visible:bg-ring active:bg-ring",
        sideBySide
          ? "inset-y-0 start-0 w-1 cursor-col-resize"
          : "inset-x-0 top-0 h-1 cursor-row-resize",
      )}
    />
  );
}
