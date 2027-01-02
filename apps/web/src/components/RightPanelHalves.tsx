import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import type { RightPanelHalf, rightPanelHalves } from "../rightPanelSplit";
import type { RightPanelSurface } from "../rightPanelStore";
import { readThreadShell } from "../state/entities";
import { type SideDrop, SideDropArea, SplitDropArea } from "./SplitDropArea";
import { ScrollArea } from "./ui/scroll-area";
import { SplitHandle } from "./WorkspaceSplit";

/** In a lower panel, two message boxes leave no room to read: it shows one half at a time. */
const MIN_SPLIT_HEIGHT = 560;
const PANEL_HEIGHT = "--right-panel-height";

/** Each message box may grow to a quarter of its own half. */
const halfStyle = (percent: number) =>
  ({
    "--composer-min-room": "0px",
    "--composer-room": `calc(var(${PANEL_HEIGHT}) * ${percent / 400})`,
  }) as CSSProperties;

export interface RightPanelSplit {
  /** Null while no side chat is below. */
  readonly bottom: ReturnType<typeof rightPanelHalves>["bottom"];
  /** What the bottom half shows. */
  readonly content: ReactNode;
  readonly onMove: (
    surfaceIds: readonly string[],
    half: RightPanelHalf,
    beforeId: string | null,
  ) => void;
  readonly onUse: (half: RightPanelHalf) => void;
  readonly onResize: (size: number) => void;
}

interface Dragged {
  readonly half: RightPanelHalf;
  /** The other half's tabs, or null when the drop would split the panel. */
  readonly strip: HTMLElement | null;
  readonly bounds: DOMRect;
}

/** How a panel of side chats is split at its present height, and the moves between its halves. */
export function useRightPanelHalves(
  split: RightPanelSplit | undefined,
  panel: {
    readonly surfaces: readonly RightPanelSurface[];
    readonly activeSurfaceId: string | null;
    readonly environmentId: EnvironmentId | null;
  },
) {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [isShort, setIsShort] = useState(false);
  const canSplit = split !== undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the panel before it paints, since its height decides whether both halves fit
  useLayoutEffect(() => {
    const host = bar?.parentElement;
    if (!host || !canSplit) return;
    const measure = () => {
      const height = host.clientHeight;
      if (height === 0) return;
      host.style.setProperty(PANEL_HEIGHT, `${height}px`);
      setIsShort(height < MIN_SPLIT_HEIGHT);
    };
    measure();
    return observeResize(host, measure);
  }, [bar, canSplit]);

  const bottom = split?.bottom ?? null;
  const both = bottom !== null && !isShort;
  const bottomAlone = bottom !== null && isShort && bottom.inUse;
  const top = both
    ? panel.surfaces.filter((surface) => !bottom.surfaces.some(({ id }) => id === surface.id))
    : panel.surfaces;
  const isBelow = (surfaceId: string) =>
    bottom?.surfaces.some((surface) => surface.id === surfaceId) === true;

  const canMove = (surfaceIds: readonly string[]) =>
    split !== undefined &&
    !isShort &&
    (bottom !== null || surfaceIds.length < top.length) &&
    panel.surfaces
      .filter((surface) => surfaceIds.includes(surface.id))
      .every(
        (surface) =>
          surface.kind === "thread" &&
          panel.environmentId !== null &&
          readThreadShell(scopeThreadRef(panel.environmentId, surface.threadId))?.lineage
            .sideChat === true,
      );

  const [dragged, setDragged] = useState<Dragged | null>(null);
  const drop = useRef<SideDrop | null>(null);
  const startDrag = (surfaceIds: readonly string[]) => {
    drop.current = null;
    const content = bar?.nextElementSibling;
    if (!bar || !content || !canMove(surfaceIds)) return;
    const fromBelow = isBelow(surfaceIds[0]!);
    const upper = bar.getBoundingClientRect();
    const lower = content.getBoundingClientRect();
    const strip = content.nextElementSibling?.querySelector<HTMLElement>(
      "[data-right-panel-bottom-tabs]",
    );
    setDragged(
      fromBelow
        ? {
            half: "top",
            strip: bar,
            bounds: new DOMRect(upper.x, upper.y, upper.width, lower.bottom - upper.top),
          }
        : {
            half: "bottom",
            strip: strip ?? null,
            bounds: strip ? strip.parentElement!.getBoundingClientRect() : lower,
          },
    );
  };
  /** Whether the tabs were let go over the other half. */
  const endDrag = (surfaceIds: readonly string[] | null) => {
    setDragged(null);
    const target = drop.current;
    drop.current = null;
    if (target === null || dragged === null || surfaceIds === null) return false;
    split?.onMove(surfaceIds, dragged.half, target.beforeId);
    return true;
  };

  const gt = useGT();
  const onDrop = (next: SideDrop | null) => {
    drop.current = next;
  };
  return {
    setBar,
    /** The tabs in the upper strip: all of them where only one half shows. */
    surfaces: top,
    activeSurfaceId: bottomAlone ? bottom.active.id : panel.activeSurfaceId,
    both,
    bottomAlone,
    /** The user was in the lower half last, which shows. */
    bottomUsed: bottom?.inUse === true,
    topStyle: both ? halfStyle(100 - bottom.size) : undefined,
    useTop: bottom !== null && both ? () => split?.onUse("top") : undefined,
    tabsBeside: (surface: RightPanelSurface) =>
      both && isBelow(surface.id) ? bottom.surfaces : top,
    isBelow,
    canMove,
    startDrag,
    endDrag,
    dropArea:
      dragged === null ? null : dragged.strip === null ? (
        <SplitDropArea
          downOnly
          bounds={dragged.bounds}
          onEdge={(edge) => onDrop(edge === null ? null : { beforeId: null })}
        />
      ) : (
        <SideDropArea
          bounds={dragged.bounds}
          strip={dragged.strip}
          label={dragged.half === "top" ? gt`Move to top` : gt`Move to bottom`}
          onDrop={onDrop}
        />
      ),
  };
}

/** The lower half: a strip of its side chats over the one that shows. */
export function RightPanelBottomHalf({
  split,
  bottom,
  alone,
  tabs,
}: {
  readonly split: RightPanelSplit;
  readonly bottom: NonNullable<RightPanelSplit["bottom"]>;
  /** The panel is too low for both halves, and its one strip lists these tabs too. */
  readonly alone: boolean;
  readonly tabs: ReactNode;
}) {
  const gt = useGT();
  const [strip, setStrip] = useState<HTMLElement | null>(null);
  const activeId = bottom.active.id;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the strip's shown tab into view once another tab takes its place
  useEffect(() => {
    strip
      ?.querySelector(`[data-panel-tab="${CSS.escape(activeId)}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId, strip]);
  const takeUse = () => split.onUse("bottom");
  return (
    <section
      aria-label={gt`Side chats below`}
      data-right-panel-bottom=""
      style={alone ? undefined : { ...halfStyle(bottom.size), flexBasis: `${bottom.size}%` }}
      onPointerDownCapture={takeUse}
      onFocusCapture={takeUse}
      className={cn(
        "relative flex min-w-0 flex-col",
        alone ? "min-h-0 flex-1" : "min-h-60 shrink grow-0 border-t border-border",
      )}
    >
      {alone ? null : (
        <div
          ref={setStrip}
          data-right-panel-bottom-tabs=""
          data-side-unused={bottom.inUse ? undefined : ""}
          className="flex h-9 shrink-0 items-center px-2"
        >
          <ScrollArea radius="none" hideScrollbars scrollFade className="min-w-0 flex-1">
            <div className="flex h-9 w-max min-w-full items-center gap-1">{tabs}</div>
          </ScrollArea>
        </div>
      )}
      <div
        className="flex min-h-0 flex-1 flex-col"
        // Focus requests wait for the panel's content here.
        {...(alone && { "data-right-panel-surface-content": "" })}
      >
        {split.content}
      </div>
      {alone ? null : (
        <SplitHandle
          size={bottom.size}
          sideBySide={false}
          label={gt`Resize the side chats`}
          onResize={split.onResize}
        />
      )}
    </section>
  );
}
