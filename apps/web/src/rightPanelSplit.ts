import type { RightPanelSurface, ThreadRightPanelState, ThreadSurface } from "./rightPanelStore";

/**
 * The lower half of a split panel, for side chats only. The panel's own `activeSurfaceId` is always
 * the upper half's, so whatever reads it for a terminal, diff or browser needs to know of no split.
 */
export interface RightPanelBottom {
  /** Which side chats are below. Their order is that of the panel's tabs. */
  readonly surfaceIds: readonly string[];
  readonly activeSurfaceId: string;
  /** Percent of the panel's height. */
  readonly size: number;
  /** The user was in this half last. */
  readonly inUse: boolean;
}

export type RightPanelHalf = "top" | "bottom";

const isBelow = (bottom: RightPanelBottom, surface: RightPanelSurface): surface is ThreadSurface =>
  surface.kind === "thread" && bottom.surfaceIds.includes(surface.id);

/** The tabs of each half. `bottom` is null without a split. */
export function rightPanelHalves(state: ThreadRightPanelState) {
  const { activeSurfaceId, bottom, surfaces } = state;
  const below = bottom
    ? surfaces.filter((entry) => isBelow(bottom, entry)).filter(({ id }) => id !== activeSurfaceId)
    : [];
  if (bottom === undefined || below.length === 0) return { top: surfaces, bottom: null };
  return {
    top: surfaces.filter((surface) => !below.some(({ id }) => id === surface.id)),
    bottom: {
      surfaces: below,
      active: below.find((surface) => surface.id === bottom.activeSurfaceId) ?? below[0]!,
      size: bottom.size,
      inUse: bottom.inUse,
    },
  };
}

/** The tab the user was in last: the only one shown, or that of one half. */
export function usedRightPanelSurface(state: ThreadRightPanelState): RightPanelSurface | null {
  const { bottom } = rightPanelHalves(state);
  if (bottom?.inUse) return bottom.active;
  return state.surfaces.find((surface) => surface.id === state.activeSurfaceId) ?? null;
}

const withoutBottom = ({ bottom: _bottom, ...state }: ThreadRightPanelState) => state;

/** Shows a tab in its own half, which is then the one in use. */
export function shownInItsHalf(
  { activeSurfaceId, bottom }: ThreadRightPanelState,
  surfaceId: string,
): Pick<ThreadRightPanelState, "activeSurfaceId" | "bottom"> {
  if (bottom === undefined) return { activeSurfaceId: surfaceId };
  return bottom.surfaceIds.includes(surfaceId)
    ? { activeSurfaceId, bottom: { ...bottom, activeSurfaceId: surfaceId, inUse: true } }
    : { activeSurfaceId: surfaceId, bottom: { ...bottom, inUse: false } };
}

export function withHalfInUse(
  state: ThreadRightPanelState,
  half: RightPanelHalf,
): ThreadRightPanelState {
  const inUse = half === "bottom";
  return state.bottom === undefined || state.bottom.inUse === inUse
    ? state
    : { ...state, bottom: { ...state.bottom, inUse } };
}

/** An agent or the server changed the panel: the user is still in the same half. */
export const keepHalfInUse = (before: ThreadRightPanelState, next: ThreadRightPanelState) =>
  before.bottom === undefined ? next : withHalfInUse(next, before.bottom.inUse ? "bottom" : "top");

/** The tab that takes the place of one that left its half: the next one, or else the last. */
function neighbour(
  before: readonly RightPanelSurface[],
  goneId: string | null,
  left: readonly RightPanelSurface[],
) {
  const index = before.findIndex((surface) => surface.id === goneId);
  const place = before
    .slice(0, Math.max(index, 0))
    .filter((surface) => left.includes(surface)).length;
  return left[Math.min(place, left.length - 1)]!.id;
}

/** Keeps each half on a tab of its own after any change, and ends the split when one is empty. */
export function settleHalves(
  before: ThreadRightPanelState,
  next: ThreadRightPanelState,
): ThreadRightPanelState {
  const { bottom } = next;
  if (next === before || bottom === undefined) return next;
  const below = next.surfaces.filter((surface) => isBelow(bottom, surface));
  const above = next.surfaces.filter((surface) => !isBelow(bottom, surface));
  if (below.length === 0) return withoutBottom(next);
  const has = (half: readonly RightPanelSurface[], id: string | null) =>
    half.some((surface) => surface.id === id);
  const shownBelow = has(below, bottom.activeSurfaceId)
    ? bottom.activeSurfaceId
    : neighbour(before.surfaces, bottom.activeSurfaceId, below);
  if (above.length === 0) return { ...withoutBottom(next), activeSurfaceId: shownBelow };
  const settled =
    below.length === bottom.surfaceIds.length && shownBelow === bottom.activeSurfaceId
      ? next
      : {
          ...next,
          bottom: {
            ...bottom,
            surfaceIds: below.map((surface) => surface.id),
            activeSurfaceId: shownBelow,
          },
        };
  if (next.activeSurfaceId === null || has(above, next.activeSurfaceId)) return settled;
  return {
    ...settled,
    activeSurfaceId: has(above, before.activeSurfaceId)
      ? before.activeSurfaceId
      : neighbour(before.surfaces, before.activeSurfaceId, above),
  };
}

/** Moves side chats to a half, before one of its tabs or last, and shows the first of them there. */
export function movedToHalf(
  state: ThreadRightPanelState,
  surfaceIds: readonly string[],
  half: RightPanelHalf,
  beforeId: string | null,
): ThreadRightPanelState {
  const isMoving = (surface: RightPanelSurface) =>
    surface.kind === "thread" && surfaceIds.includes(surface.id);
  const moving = state.surfaces.filter(isMoving);
  const surfaces = state.surfaces.filter((surface) => !isMoving(surface));
  const [first] = moving;
  // Without a split, the upper half needs a tab to keep.
  if (!first || surfaces.length === 0) return state;
  const index = surfaces.findIndex((surface) => surface.id === beforeId);
  surfaces.splice(index < 0 ? surfaces.length : index, 0, ...moving);
  const stayed = state.bottom?.surfaceIds.filter((id) => !surfaceIds.includes(id)) ?? [];
  const next = {
    ...state,
    surfaces,
    bottom: {
      activeSurfaceId: first.id,
      size: 50,
      ...state.bottom,
      surfaceIds: half === "bottom" ? [...stayed, ...moving.map(({ id }) => id)] : stayed,
      inUse: half === "bottom",
    },
  };
  return settleHalves(state, { ...next, ...shownInItsHalf(next, first.id) });
}

/** What a reload brings back, when it still fits the tabs that came back. */
export function restoredBottom(
  saved: unknown,
  surfaces: readonly RightPanelSurface[],
  shownAbove: string | null,
): { bottom?: RightPanelBottom } {
  if (!saved || typeof saved !== "object") return {};
  const { surfaceIds, activeSurfaceId, size, inUse } = saved as Partial<
    Record<keyof RightPanelBottom, unknown>
  >;
  const below = Array.isArray(surfaceIds)
    ? surfaces.filter(
        ({ id, kind }) => kind === "thread" && id !== shownAbove && surfaceIds.includes(id),
      )
    : [];
  const [first] = below;
  if (!first || below.length === surfaces.length) return {};
  return {
    bottom: {
      surfaceIds: below.map((surface) => surface.id),
      activeSurfaceId: below.find((surface) => surface.id === activeSurfaceId)?.id ?? first.id,
      size: typeof size === "number" && size >= 25 && size <= 75 ? size : 50,
      inUse: inUse === true,
    },
  };
}
