export type SplitDirection = "right" | "down";
export type SplitEdge = SplitDirection | "left" | "up";

/** Side-by-side or stacked parts of the workspace, each a pane's id or split again. */
export interface SplitLayout {
  readonly direction: SplitDirection;
  readonly children: readonly WorkspaceLayout[];
  /** Each child's share, in percent. */
  readonly sizes: readonly number[];
}
export type WorkspaceLayout = number | SplitLayout;

/** Each pane is a whole chat, with its own message list, panels and terminals. */
export const MAX_PANES = 4;
/** What two neighbours share is never divided more unevenly than this, in percent. */
export const MIN_SPLIT_SIZE = 25;
export const clampSplitSize = (size: number) =>
  Math.min(100 - MIN_SPLIT_SIZE, Math.max(MIN_SPLIT_SIZE, size));

/** In percent of the workspace. */
export interface PaneRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export const WHOLE: PaneRect = { x: 0, y: 0, width: 100, height: 100 };

/** The line between a split's child and the next one. */
export interface SplitDivider {
  /** The split, as the child indexes that lead to it. */
  readonly path: readonly number[];
  readonly index: number;
  readonly direction: SplitDirection;
  readonly rect: PaneRect;
  /** Where the two children are, together. */
  readonly pair: PaneRect;
  /** The first child's share of it, in percent. */
  readonly size: number;
}

const evenSizes = (count: number) => Array.from({ length: count }, () => 100 / count);

/** Left to right, then top to bottom. */
export const panesOf = (layout: WorkspaceLayout): readonly number[] =>
  typeof layout === "number" ? [layout] : layout.children.flatMap(panesOf);

function splitOf(
  direction: SplitDirection,
  parts: readonly { readonly layout: WorkspaceLayout; readonly size: number }[],
): WorkspaceLayout | null {
  // A row within a row is one row.
  const flat = parts.flatMap(({ layout, size }) =>
    typeof layout !== "number" && layout.direction === direction
      ? layout.children.map((child, index) => ({
          layout: child,
          size: (size * layout.sizes[index]!) / 100,
        }))
      : [{ layout, size }],
  );
  if (flat.length < 2) return flat[0]?.layout ?? null;
  const total = flat.reduce((sum, { size }) => sum + size, 0);
  return {
    direction,
    children: flat.map(({ layout }) => layout),
    sizes: flat.map(({ size }) => (size / total) * 100),
  };
}

/** Puts a new pane on an edge of another one. Panes that come to share a row share it evenly. */
export function withPane(
  layout: WorkspaceLayout,
  at: number,
  pane: number,
  edge: SplitEdge,
): WorkspaceLayout {
  const direction = edge === "left" || edge === "right" ? "right" : "down";
  const isBefore = edge === "left" || edge === "up";
  if (layout === at) {
    return { direction, children: isBefore ? [pane, at] : [at, pane], sizes: evenSizes(2) };
  }
  if (typeof layout === "number") return layout;
  const index = layout.children.indexOf(at);
  if (index !== -1 && layout.direction === direction) {
    const children = layout.children.toSpliced(isBefore ? index : index + 1, 0, pane);
    return { direction, children, sizes: evenSizes(children.length) };
  }
  return {
    ...layout,
    children: layout.children.map((child) => withPane(child, at, pane, edge)),
  };
}

/** Its neighbours take the room of a pane that goes. Null when none is left. */
export function withoutPane(layout: WorkspaceLayout, pane: number): WorkspaceLayout | null {
  if (typeof layout === "number") return layout === pane ? null : layout;
  return splitOf(
    layout.direction,
    layout.children.flatMap((child, index) => {
      const left = withoutPane(child, pane);
      return left === null ? [] : [{ layout: left, size: layout.sizes[index]! }];
    }),
  );
}

/** The pane next to this one, which takes over when it goes: the one before it, or else after. */
export function neighbourOf(layout: WorkspaceLayout, pane: number): number | null {
  if (typeof layout === "number") return null;
  const index = layout.children.findIndex((child) => panesOf(child).includes(pane));
  const child = layout.children[index];
  if (child === undefined) return null;
  const within = neighbourOf(child, pane);
  if (within !== null) return within;
  return index > 0
    ? panesOf(layout.children[index - 1]!).at(-1)!
    : panesOf(layout.children[index + 1]!)[0]!;
}

/** Where each pane is, and the lines between them. */
export function placeLayout(layout: WorkspaceLayout): {
  readonly panes: ReadonlyMap<number, PaneRect>;
  readonly dividers: readonly SplitDivider[];
} {
  const panes = new Map<number, PaneRect>();
  const dividers: SplitDivider[] = [];
  const place = (node: WorkspaceLayout, rect: PaneRect, path: readonly number[]) => {
    if (typeof node === "number") {
      panes.set(node, rect);
      return;
    }
    const isRow = node.direction === "right";
    let start = 0;
    node.children.forEach((child, index) => {
      const size = node.sizes[index]!;
      const part = isRow
        ? { ...rect, x: rect.x + (rect.width * start) / 100, width: (rect.width * size) / 100 }
        : { ...rect, y: rect.y + (rect.height * start) / 100, height: (rect.height * size) / 100 };
      place(child, part, [...path, index]);
      start += size;
      const next = node.sizes[index + 1];
      if (next === undefined) return;
      dividers.push({
        path,
        index,
        direction: node.direction,
        size: (size / (size + next)) * 100,
        pair: isRow
          ? { ...part, width: (rect.width * (size + next)) / 100 }
          : { ...part, height: (rect.height * (size + next)) / 100 },
        rect: isRow
          ? { ...part, x: part.x + part.width, width: 0 }
          : { ...part, y: part.y + part.height, height: 0 },
      });
    });
  };
  place(layout, WHOLE, []);
  return { panes, dividers };
}

/**
 * Divides what the two parts at a divider share, in percent for the first. Null makes all parts of
 * that split the same size.
 */
export function withDivider(
  layout: WorkspaceLayout,
  { path, index }: Pick<SplitDivider, "path" | "index">,
  size: number | null,
): WorkspaceLayout {
  if (typeof layout === "number") return layout;
  const [step, ...rest] = path;
  if (step !== undefined) {
    return {
      ...layout,
      children: layout.children.map((child, at) =>
        at === step ? withDivider(child, { path: rest, index }, size) : child,
      ),
    };
  }
  if (size === null) return { ...layout, sizes: evenSizes(layout.children.length) };
  const shared = layout.sizes[index]! + layout.sizes[index + 1]!;
  const first = (shared * clampSplitSize(size)) / 100;
  return { ...layout, sizes: layout.sizes.toSpliced(index, 2, first, shared - first) };
}

/** A layout from storage, without what is damaged in it. */
export function restoredLayout(value: unknown): WorkspaceLayout | null {
  const seen = new Set<number>();
  const restore = (node: unknown): WorkspaceLayout | null => {
    if (typeof node === "number") {
      if (!Number.isSafeInteger(node) || node < 0 || seen.has(node) || seen.size === MAX_PANES)
        return null;
      seen.add(node);
      return node;
    }
    const split = node as Partial<Record<keyof SplitLayout, unknown>> | null | undefined;
    if (split?.direction !== "right" && split?.direction !== "down") return null;
    if (!Array.isArray(split.children)) return null;
    const sizes: readonly unknown[] = Array.isArray(split.sizes) ? split.sizes : [];
    const isSized =
      sizes.length === split.children.length &&
      sizes.every((size) => typeof size === "number" && size > 0 && size < 100);
    return splitOf(
      split.direction,
      split.children.flatMap((child, index) => {
        const layout = restore(child);
        return layout === null ? [] : [{ layout, size: isSized ? (sizes[index] as number) : 1 }];
      }),
    );
  };
  return restore(value);
}
