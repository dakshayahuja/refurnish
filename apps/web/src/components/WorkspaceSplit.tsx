import { useGT } from "gt-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type SyntheticEvent,
  useEffect,
  useRef,
  useState,
} from "react";

import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import {
  clampSplitSize,
  MIN_SPLIT_SIZE,
  useWorkspaceTabsStore,
  type WorkspaceSplit as Split,
} from "../workspaceTabsStore";

/** On the split's parent: the width the first side's window-fixed controls must stay clear of. */
export const SPLIT_WIDTH_PROPERTY = "--workspace-split-width";
/** On the second side: its distance from the window's top. */
export const SPLIT_TOP_PROPERTY = "--workspace-split-top";

/**
 * The second side: a tab bar over a whole chat, with its own side panel, terminal drawer and thread
 * details, as in a pop-out window.
 */
export function WorkspaceSplit({
  split,
  sideBySide,
  onUse,
  children,
}: {
  readonly split: Split;
  /** Also false when a side panel needs the width a split to the right would take. */
  readonly sideBySide: boolean;
  readonly onUse: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const changeSplit = useWorkspaceTabsStore((state) => state.changeSplit);
  // The split's own buttons lie on this side, but act on both.
  const takeUse = ({ target }: SyntheticEvent) => {
    if (!(target instanceof Element && target.closest("[data-split-controls]"))) onUse();
  };
  const [pane, setPane] = useState<HTMLElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the pane, since each chat's controls are fixed to the window's edges
  useEffect(() => {
    const parent = pane?.parentElement;
    if (!pane || !parent) return;
    const measure = () => {
      parent.style.setProperty(SPLIT_WIDTH_PROPERTY, sideBySide ? `${pane.offsetWidth}px` : "0px");
      pane.style.setProperty(SPLIT_TOP_PROPERTY, `${pane.getBoundingClientRect().top}px`);
    };
    measure();
    const stop = observeResize(pane, measure);
    return () => {
      stop();
      parent.style.removeProperty(SPLIT_WIDTH_PROPERTY);
    };
  }, [pane, sideBySide]);
  return (
    <section
      ref={setPane}
      aria-label={gt`Second chat`}
      data-workspace-split={sideBySide ? "right" : "down"}
      style={{ flexBasis: `${split.size}%` }}
      onPointerDownCapture={takeUse}
      onFocusCapture={takeUse}
      className={cn(
        "relative flex min-h-0 min-w-0 shrink-0 grow-0 flex-col border-border bg-background",
        sideBySide ? "border-s" : "border-t",
      )}
    >
      {children}
      {/* Last, so that it is cut out of the tab bar, which drags the window. */}
      <SplitHandle
        size={split.size}
        sideBySide={sideBySide}
        label={gt`Resize the two chats`}
        onResize={(size) => changeSplit({ size })}
      />
    </section>
  );
}

/** On the pane's own edge: over the first side's header it would drag the window instead. */
export function SplitHandle({
  size,
  sideBySide,
  label,
  onResize,
}: {
  readonly size: number;
  readonly sideBySide: boolean;
  readonly label: string;
  readonly onResize: (size: number) => void;
}) {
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
    if (dragged.current !== null) onResize(dragged.current);
    dragged.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: 5, ArrowUp: 5, ArrowRight: -5, ArrowDown: -5 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    onResize(clampSplitSize(size + step));
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={sideBySide ? "vertical" : "horizontal"}
      aria-valuenow={Math.round(size)}
      aria-valuemin={MIN_SPLIT_SIZE}
      aria-valuemax={100 - MIN_SPLIT_SIZE}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onRelease}
      onDoubleClick={() => onResize(50)}
      onKeyDown={onKeyDown}
      className={cn(
        "absolute z-60 touch-none [-webkit-app-region:no-drag] outline-none select-none hover:bg-border focus-visible:bg-ring active:bg-ring",
        sideBySide
          ? "inset-y-0 start-0 w-1 cursor-col-resize"
          : "inset-x-0 top-0 h-1 cursor-row-resize",
      )}
    />
  );
}
