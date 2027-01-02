import { startPaletteThreadDrag } from "./CommandPalette.drag";
import { useLegendListRef } from "~/hooks/useLegendListRef";
import { useStableCallback } from "~/hooks/useStableCallback";
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToParentElement } from "@dnd-kit/modifiers";
import { arrayMove, rectSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS as DragCSS } from "@dnd-kit/utilities";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { ChevronDownIcon, ChevronRightIcon, PinIcon } from "~/classicIcons";
import { type ComponentProps, Fragment, memo, type RefObject, useState } from "react";
import { T } from "gt-react";
import { createStore, useStore } from "zustand";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { shortcutLabelForCommand } from "../keybindings";
import {
  type CommandPaletteActionItem,
  type CommandPaletteFold,
  type CommandPaletteGroup,
  type CommandPaletteMachine,
  type CommandPaletteRow,
  type CommandPaletteSubmenuItem,
} from "./CommandPalette.logic";
import {
  CommandCollection,
  CommandGroup,
  CommandGroupLabel,
  CommandItem,
  CommandList,
  CommandListHeading,
  CommandListVirtualized,
  CommandShortcut,
} from "./ui/command";
import { getVirtualizedScrollFadeClassName } from "./ui/scroll-area";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { ProjectPinButton } from "./ProjectPinButton";
import { Spinner } from "./ui/spinner";
import { SearchMatchHintLine, ThreadSearchMatchExcerpt } from "./ThreadSearchMatch";
import { PickerRowContent } from "./ui/picker-row-content";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

/** Kept outside React state so moving the highlight renders two rows, not the whole palette. */
export const createPaletteHighlight = () => createStore(() => ({ value: null as string | null }));

type PaletteHighlight = ReturnType<typeof createPaletteHighlight>;

interface CommandPaletteResultsProps {
  emptyStateMessage?: string;
  groups: ReadonlyArray<CommandPaletteGroup>;
  highlightedItemValue?: string | null;
  isActionsOnly: boolean;
  keybindings: ResolvedKeybindingsConfig;
  onExecuteItem: (item: CommandPaletteActionItem | CommandPaletteSubmenuItem) => void;
  pendingItemValue?: string | null;
}

function CommandPaletteEmptyState(props: { emptyStateMessage?: string; isActionsOnly: boolean }) {
  return (
    <div className="py-10 text-center text-sm text-muted-foreground">
      {props.emptyStateMessage ??
        (props.isActionsOnly ? (
          <T>No matching actions.</T>
        ) : (
          <T>No matching commands, projects, or threads.</T>
        ))}
    </div>
  );
}

export function CommandPaletteResults(props: CommandPaletteResultsProps) {
  if (props.groups.length === 0) {
    return <CommandPaletteEmptyState {...props} />;
  }

  return (
    <CommandList>
      {props.groups.map((group) => (
        <CommandGroup items={group.items} key={group.value}>
          {group.label ? <CommandGroupLabel>{group.label}</CommandGroupLabel> : null}
          <CommandCollection>
            {(item) =>
              item.disabled ? (
                <DisabledCommandPaletteResultRow item={item} key={item.value} />
              ) : (
                <CommandPaletteResultRow
                  item={item}
                  key={item.value}
                  keybindings={props.keybindings}
                  isActive={props.highlightedItemValue === item.value}
                  onExecuteItem={props.onExecuteItem}
                />
              )
            }
          </CommandCollection>
        </CommandGroup>
      ))}
    </CommandList>
  );
}

// A row scrolled to exactly this far down sits right under its machine's heading.
const HELD_HEADING_HEIGHT = 41;

export function scrollCommandPaletteRowIntoView(
  list: LegendListRef | null,
  rowIndex: number,
  isFirstItem: boolean,
  hasHeldHeading = false,
) {
  if (isFirstItem) {
    void list?.scrollToOffset({ offset: 0, animated: false });
    return;
  }
  void list?.scrollIndexIntoView({
    index: rowIndex,
    animated: false,
    viewportMargin: { start: hasHeldHeading ? HELD_HEADING_HEIGHT : 24, end: 24 },
  });
}

// Keeps a mounted row's old data when it shows the same item, so typing re-renders only the
// rows whose item or position changed.
function commandPaletteRowsAreEqual(previous: CommandPaletteRow, next: CommandPaletteRow) {
  if (previous.kind === "label" || next.kind === "label") {
    return (
      previous.kind === "label" &&
      next.kind === "label" &&
      previous.label === next.label &&
      previous.machine === next.machine &&
      previous.fold?.folded === next.fold?.folded &&
      previous.fold?.count === next.fold?.count &&
      previous.pills === next.pills &&
      previous.first === next.first
    );
  }
  if (previous.kind === "pills" || next.kind === "pills") {
    return (
      previous.kind === "pills" &&
      next.kind === "pills" &&
      previous.pills.length === next.pills.length &&
      previous.pills.every(
        (pill, index) =>
          pill.item === next.pills[index]?.item && pill.itemIndex === next.pills[index].itemIndex,
      )
    );
  }
  return (
    previous.item === next.item &&
    previous.itemIndex === next.itemIndex &&
    previous.machineRow === next.machineRow
  );
}

interface CommandPaletteVirtualizedResultsProps extends Omit<
  CommandPaletteResultsProps,
  "groups" | "highlightedItemValue"
> {
  highlight: PaletteHighlight;
  /** Shows the first row as active until the user highlights one, matching what Enter runs. */
  highlightsFirstRow: boolean;
  rows: ReadonlyArray<CommandPaletteRow>;
  listRef: RefObject<LegendListRef | null>;
  /** Gets every pill's value in its new order after a drag. */
  onArrangePills: (values: ReadonlyArray<string>) => void;
  onHoverItem?: (value: string) => void;
  /** The pointer moved over, pressed or scrolled the results, even on the highlighted one. */
  onInteract?: (() => void) | undefined;
}

/** Pass flat items with virtualized to Command, scroll highlights via listRef, and handle Enter for
 * unmounted rows. */
export function CommandPaletteVirtualizedResults(props: CommandPaletteVirtualizedResultsProps) {
  const { listRef } = props;
  // The palette rebuilds its handler every render; a stable one keeps rows from re-rendering.
  const onExecuteItem = useStableCallback(props.onExecuteItem);
  const onArrangePills = useStableCallback(props.onArrangePills);
  const onHoverItem = useStableCallback((value: string) => props.onHoverItem?.(value));
  const [scrollFade, setScrollFade] = useState({ top: false, bottom: false });
  const updateScrollFade = () => {
    const metrics = listRef.current?.getState();
    if (!metrics) return;
    const top = !metrics.isAtStart;
    const bottom = !metrics.isAtEnd;
    setScrollFade((current) =>
      current.top === top && current.bottom === bottom ? current : { top, bottom },
    );
  };
  const scrollRef = useLegendListRef(listRef, updateScrollFade);
  // Kept rows re-render only when this changes, so it holds everything rows read besides their
  // item and the highlight, which each row subscribes to.
  const rowInputs = {
    keybindings: props.keybindings,
    scrolled: scrollFade.top,
    pendingItemValue: props.pendingItemValue,
    highlightsFirstRow: props.highlightsFirstRow,
  };

  if (props.rows.length === 0) {
    return <CommandPaletteEmptyState {...props} />;
  }

  const machineRowIndices = props.rows.flatMap((row, index) =>
    row.kind === "label" && row.machine ? [index] : [],
  );

  return (
    <CommandListVirtualized
      onMouseMove={props.onInteract}
      onPointerDown={props.onInteract}
      onWheel={props.onInteract}
    >
      <LegendList<CommandPaletteRow>
        ref={scrollRef}
        data={props.rows}
        stickyHeaderIndices={machineRowIndices}
        initialScrollOffset={0}
        keyExtractor={(row) => row.key}
        itemsAreEqual={commandPaletteRowsAreEqual}
        getItemType={(row) => row.kind}
        extraData={rowInputs}
        renderItem={({ item: row }) =>
          row.kind === "label" ? (
            row.machine ? (
              <div
                className={cn(
                  !row.first && "border-t border-border pt-1",
                  row.fold?.folded && "pb-1",
                  // Rows pass under the heading held at the top.
                  scrollFade.top && "bg-background",
                )}
              >
                <CommandListHeading>
                  <MachineHeading machine={row.machine} fold={row.fold} />
                </CommandListHeading>
              </div>
            ) : row.pills ? (
              <CommandListHeading>
                <span className="flex items-center gap-1.5">
                  <PinIcon aria-hidden className="size-3 shrink-0 text-primary" />
                  {row.label}
                </span>
              </CommandListHeading>
            ) : (
              <div className={row.first ? undefined : "pt-1.5"}>
                <CommandListHeading>{row.label}</CommandListHeading>
              </div>
            )
          ) : row.kind === "pills" ? (
            <CommandPalettePills
              pills={row.pills}
              highlight={props.highlight}
              highlightsFirstRow={props.highlightsFirstRow}
              pendingItemValue={props.pendingItemValue ?? null}
              keybindings={props.keybindings}
              onExecuteItem={onExecuteItem}
              onHoverItem={onHoverItem}
              onArrange={onArrangePills}
            />
          ) : row.itemIndex === null ? (
            <DisabledCommandPaletteResultRow item={row.item} />
          ) : (
            <div className={cn(row.machineRow === "last" && "pb-2")}>
              <HighlightableResultRow
                index={row.itemIndex}
                item={row.item}
                keybindings={props.keybindings}
                highlight={props.highlight}
                isDefault={props.highlightsFirstRow && row.itemIndex === 0}
                isPending={props.pendingItemValue === row.item.value}
                onExecuteItem={onExecuteItem}
                onHoverItem={onHoverItem}
                indented={row.machineRow !== null}
              />
            </div>
          )
        }
        estimatedItemSize={40}
        drawDistance={400}
        onLayout={updateScrollFade}
        onScroll={updateScrollFade}
        onReady={updateScrollFade}
        // Legend counts style padding (not class padding) in its size, end state and row positions.
        // Rows would show in padding above a held heading.
        style={{ paddingTop: machineRowIndices.length > 0 ? 0 : 8, paddingBottom: 8 }}
        contentContainerClassName="px-2"
        className={cn(
          "min-h-0 scroll-py-6 overflow-x-hidden overscroll-y-contain [&::-webkit-scrollbar-track]:my-2",
          getVirtualizedScrollFadeClassName(
            // The fade would wash out the heading held at the top.
            machineRowIndices.length > 0 ? { ...scrollFade, top: false } : scrollFade,
          ),
        )}
      />
    </CommandListVirtualized>
  );
}

function MachineHeading({
  machine,
  fold,
}: {
  readonly machine: CommandPaletteMachine;
  readonly fold: CommandPaletteFold | undefined;
}) {
  const content = (
    <>
      <EnvironmentMachineIcon
        aria-hidden
        kind={machine.machine}
        className="size-4 shrink-0 text-muted-foreground"
      />
      <span className="truncate font-semibold text-foreground" dir={textDirection(machine.name)}>
        {machine.name}
      </span>
      {machine.ownDevice ? (
        <span className="shrink-0 font-normal text-muted-foreground text-xs">
          {machine.ownDevice}
        </span>
      ) : null}
    </>
  );
  if (!fold) return <span className="flex items-center gap-2 text-sm">{content}</span>;
  return (
    <button
      type="button"
      aria-expanded={!fold.folded}
      // The whole line is the target, and the search input keeps the focus.
      // No fill on hover: it would run into the highlighted row below.
      className="group/heading -mx-2 -my-1.5 flex h-9 w-[calc(100%+1rem)] cursor-pointer items-center gap-2 rounded-lg px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      onMouseDown={(event) => event.preventDefault()}
      onClick={fold.toggle}
    >
      {content}
      {fold.folded ? (
        <span className="ms-auto shrink-0 font-normal text-muted-foreground text-xs tabular-nums group-hover/heading:text-foreground">
          {fold.count}
        </span>
      ) : null}
      <ChevronDownIcon
        aria-hidden
        className={cn(
          "size-3.5 shrink-0 text-muted-foreground transition-transform group-hover/heading:text-foreground",
          fold.folded ? "-rotate-90" : "ms-auto",
        )}
      />
    </button>
  );
}

/**
 * Project and environment for a thread row whose second line shows a message
 * snippet or match hint instead, so similar rows can still be told apart.
 */
function ThreadRowContext({
  item,
}: {
  item: CommandPaletteActionItem | CommandPaletteSubmenuItem;
}) {
  if (!item.threadSearch || !(item.threadContentMatch || item.matchHint)) return null;
  // A "Project: …" hint already names the project.
  const parts = [
    { key: "project", label: item.threadSearch.projectTitle },
    { key: "environment", label: item.threadSearch.environmentLabel },
  ].flatMap(({ key, label }) => (label && label !== item.matchHint?.text ? [{ key, label }] : []));
  return parts.length > 0 ? (
    <span className="flex max-w-[45%] shrink-0 gap-1 overflow-hidden text-muted-foreground/70 text-xs">
      {parts.map(({ key, label }, index) => (
        <Fragment key={key}>
          {index > 0 ? <span>·</span> : null}
          {/* The environment shrinks first, so the project name stays readable. */}
          <bdi
            className={cn("truncate", index === 0 && "max-w-full shrink-0")}
            dir={textDirection(label)}
          >
            {label}
          </bdi>
        </Fragment>
      ))}
    </span>
  ) : null;
}

function PrefixedTitle({ prefix, name }: { prefix: string; name: string }) {
  return (
    <span className="flex min-w-0" dir={textDirection(prefix)}>
      <span className="max-w-full shrink-0 truncate whitespace-pre">{prefix}</span>
      <bdi className="truncate" dir={textDirection(name)}>
        {name}
      </bdi>
    </span>
  );
}

function CommandPaletteResultContent({
  item,
  descriptionBelow,
  indented = false,
}: {
  item: CommandPaletteActionItem | CommandPaletteSubmenuItem;
  descriptionBelow?: boolean;
  indented?: boolean | undefined;
}) {
  const { title } = item;
  const inlineDescription =
    item.description &&
    !item.threadContentMatch &&
    !item.matchHint &&
    !(descriptionBelow ?? item.descriptionBelow)
      ? item.description
      : null;
  const description = inlineDescription ? null : item.threadContentMatch ? (
    <ThreadSearchMatchExcerpt match={item.threadContentMatch} />
  ) : item.description ? (
    item.matchHint ? (
      <SearchMatchHintLine hint={item.matchHint} />
    ) : (
      <span className="min-w-0 text-muted-foreground/70 text-xs">{item.description}</span>
    )
  ) : null;

  return (
    <PickerRowContent
      variant="palette"
      className={cn(item.keepTitleWhole && "flex-initial", indented && "ms-6")}
      icon={item.icon}
      title={
        <>
          {typeof title === "string" && item.titlePrefix ? (
            <PrefixedTitle prefix={item.titlePrefix} name={title.slice(item.titlePrefix.length)} />
          ) : (
            <span
              className="truncate"
              dir={typeof title === "string" ? textDirection(title) : undefined}
            >
              {title}
            </span>
          )}
          {inlineDescription ? (
            <span
              className="min-w-0 shrink-[4] truncate text-muted-foreground/70 text-xs"
              dir={
                typeof inlineDescription === "string" ? textDirection(inlineDescription) : undefined
              }
            >
              {inlineDescription}
            </span>
          ) : null}
          {description ? <ThreadRowContext item={item} /> : null}
        </>
      }
      description={description}
    />
  );
}

function DisabledCommandPaletteResultRow(props: {
  item: CommandPaletteActionItem | CommandPaletteSubmenuItem;
}) {
  return (
    <div className="flex min-h-8 select-none items-center gap-2 rounded-sm px-2 py-1.5 text-base opacity-64 sm:min-h-7 sm:text-sm">
      {/* A disabled row's description says why; keep all of it. */}
      <CommandPaletteResultContent item={props.item} descriptionBelow />
      {props.item.titleTrailingContent}
    </div>
  );
}

const CommandPaletteResultRow = memo(function CommandPaletteResultRow(props: {
  index?: number;
  item: CommandPaletteActionItem | CommandPaletteSubmenuItem;
  isActive: boolean;
  isPending?: boolean;
  keybindings: ResolvedKeybindingsConfig;
  onExecuteItem: (item: CommandPaletteActionItem | CommandPaletteSubmenuItem) => void;
  /** Lines the icon up with the machine's name in its heading. */
  indented?: boolean;
  onHoverItem?: (value: string) => void;
}) {
  const shortcutLabel = props.item.shortcutCommand
    ? shortcutLabelForCommand(
        props.keybindings,
        props.item.shortcutCommand,
        props.item.shortcutContext && { context: props.item.shortcutContext },
      )
    : null;

  return (
    <CommandItem
      {...(props.index === undefined ? {} : { index: props.index })}
      value={props.item.value}
      active={props.isActive}
      aria-busy={props.isPending || undefined}
      {...(props.item.kind === "action" && props.item.checked !== undefined
        ? { "aria-checked": props.item.checked }
        : {})}
      onPointerDown={(event) => {
        if (props.item.threadRef) {
          startPaletteThreadDrag(
            event.nativeEvent,
            props.item.threadRef,
            props.item.searchTitle ??
              (typeof props.item.title === "string" ? props.item.title : "Thread"),
          );
        }
      }}
      // Base UI reports no hover on the row it already highlights, even if the user never chose it.
      onMouseMove={() => props.onHoverItem?.(props.item.value)}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={() => {
        props.onExecuteItem(props.item);
      }}
    >
      <CommandPaletteResultContent item={props.item} indented={props.indented} />
      {props.item.titleTrailingContent}
      {props.isPending ? (
        <span className="inline-flex shrink-0">
          <Spinner size="sm" tone="muted" />
        </span>
      ) : null}
      {props.item.kind === "action" && props.item.pin ? (
        <ProjectPinButton
          name={props.item.pin.name}
          pinned={props.item.pin.pinned}
          onToggle={props.item.pin.toggle}
          shortcutLabel={shortcutLabelForCommand(props.keybindings, "thread.pin")}
          active={props.isActive}
        />
      ) : null}
      {props.item.timestamp ? (
        <span className="min-w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground/70">
          {props.item.timestamp}
        </span>
      ) : null}
      {shortcutLabel ? <CommandShortcut>{shortcutLabel}</CommandShortcut> : null}
      {props.item.kind === "submenu" ? (
        <ChevronRightIcon className="-me-0.5 ms-auto size-4 shrink-0 text-muted-foreground/70" />
      ) : null}
    </CommandItem>
  );
});

function HighlightableResultRow({
  highlight,
  isDefault,
  ...row
}: Omit<ComponentProps<typeof CommandPaletteResultRow>, "isActive"> & {
  highlight: PaletteHighlight;
  isDefault: boolean;
}) {
  const isActive = useStore(highlight, ({ value }) =>
    value === null ? isDefault : value === row.item.value,
  );
  return <CommandPaletteResultRow {...row} isActive={isActive} />;
}
type Pill = Extract<CommandPaletteRow, { kind: "pills" }>["pills"][number];

/** Pills fill the width, up to three to a row, and a drag rearranges them. */
function CommandPalettePills(props: {
  pills: ReadonlyArray<Pill>;
  highlight: PaletteHighlight;
  highlightsFirstRow: boolean;
  pendingItemValue: string | null;
  keybindings: ResolvedKeybindingsConfig;
  onExecuteItem: (item: CommandPaletteActionItem | CommandPaletteSubmenuItem) => void;
  onHoverItem: (value: string) => void;
  onArrange: (values: ReadonlyArray<string>) => void;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const values = props.pills.map(({ item }) => item.value);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = values.indexOf(String(active.id));
    const to = values.indexOf(String(over.id));
    if (from !== -1 && to !== -1) props.onArrange(arrayMove(values, from, to));
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToParentElement]}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={values} strategy={rectSortingStrategy}>
        <div className="pb-3">
          <div
            className={cn("grid gap-1.5", props.pills.length < 3 ? "grid-cols-2" : "grid-cols-3")}
          >
            {props.pills.map(({ item, itemIndex }) => (
              <CommandPaletteResultPill
                key={item.value}
                index={itemIndex}
                item={item}
                keybindings={props.keybindings}
                highlight={props.highlight}
                isDefault={props.highlightsFirstRow && itemIndex === 0}
                isPending={props.pendingItemValue === item.value}
                onExecuteItem={props.onExecuteItem}
                onHoverItem={props.onHoverItem}
              />
            ))}
          </div>
        </div>
      </SortableContext>
    </DndContext>
  );
}

const CommandPaletteResultPill = memo(function CommandPaletteResultPill(props: {
  index: number;
  item: CommandPaletteActionItem | CommandPaletteSubmenuItem;
  highlight: PaletteHighlight;
  isDefault: boolean;
  isPending: boolean;
  keybindings: ResolvedKeybindingsConfig;
  onExecuteItem: (item: CommandPaletteActionItem | CommandPaletteSubmenuItem) => void;
  onHoverItem: (value: string) => void;
}) {
  const { item } = props;
  const isActive = useStore(props.highlight, ({ value }) =>
    value === null ? props.isDefault : value === item.value,
  );
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.value,
  });
  const pin = item.kind === "action" ? item.pin : undefined;
  const shortcutLabel = item.shortcutCommand
    ? shortcutLabelForCommand(props.keybindings, item.shortcutCommand)
    : null;
  return (
    <div
      ref={setNodeRef}
      // The list item cancels the press on its way up, and a cancelled press starts no drag.
      // The pin button hides its release, which would leave a drag running.
      onPointerDownCapture={(event) => {
        if (event.target instanceof Element && event.target.closest("button")) return;
        listeners?.onPointerDown?.(event);
      }}
      style={{ transform: DragCSS.Translate.toString(transform), transition }}
      className={cn(
        "group/pill min-w-0 overflow-hidden rounded-lg bg-popover inset-ring inset-ring-foreground/12 hover:inset-ring-foreground/20",
        isDragging && "relative z-10 shadow-lg",
      )}
    >
      <Tooltip disabled={isDragging}>
        <TooltipTrigger render={<div className="h-full" />}>
          <CommandItem
            index={props.index}
            value={item.value}
            active={isActive}
            aria-busy={props.isPending || undefined}
            className="h-full"
            onMouseMove={() => props.onHoverItem(item.value)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => props.onExecuteItem(item)}
          >
            <span className="flex min-w-0 flex-1 gap-2 self-stretch">
              <span className="flex h-5 shrink-0 items-center">{item.icon}</span>
              <span className="flex min-w-0 flex-1 flex-col justify-between">
                <span className="line-clamp-3 min-w-0 font-medium leading-5 wrap-break-word">
                  {item.title}
                  {item.titleTrailingContent ? (
                    <span className="font-normal text-muted-foreground text-xs">
                      {" "}
                      {item.titleTrailingContent}
                    </span>
                  ) : null}
                </span>
                <span className="flex h-5 items-center gap-1.5 text-muted-foreground text-xs">
                  <span className="min-w-0 flex-1">{item.description}</span>
                  {shortcutLabel ? (
                    <span
                      className={cn(
                        "shrink-0 tabular-nums",
                        pin && "group-hover/pill:hidden pointer-coarse:hidden",
                      )}
                    >
                      {shortcutLabel}
                    </span>
                  ) : null}
                  {pin ? (
                    <span
                      className={cn(
                        "-my-1 -me-1 shrink-0",
                        shortcutLabel && "hidden group-hover/pill:block pointer-coarse:block",
                      )}
                    >
                      <ProjectPinButton
                        name={pin.name}
                        pinned={pin.pinned}
                        onToggle={pin.toggle}
                        shortcutLabel={shortcutLabelForCommand(props.keybindings, "thread.pin")}
                        active
                      />
                    </span>
                  ) : null}
                </span>
              </span>
            </span>
          </CommandItem>
        </TooltipTrigger>
        {item.tooltip ? <TooltipPopup side="bottom">{item.tooltip}</TooltipPopup> : null}
      </Tooltip>
    </div>
  );
});
