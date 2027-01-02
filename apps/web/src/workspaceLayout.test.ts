import { expect, it } from "vite-plus/test";

import {
  neighbourOf,
  panesOf,
  placeLayout,
  restoredLayout,
  withDivider,
  withoutPane,
  withPane,
} from "./workspaceLayout";

const rects = (layout: Parameters<typeof placeLayout>[0]) =>
  Object.fromEntries(
    [...placeLayout(layout).panes].map(([pane, { x, y, width, height }]) => [
      pane,
      [x, y, width, height].map(Math.round),
    ]),
  );

it("puts panes in a row, in a grid, or one beside two", () => {
  const row = withPane(withPane(0, 0, 1, "right"), 1, 2, "right");
  expect(rects(row)).toEqual({ 0: [0, 0, 33, 100], 1: [33, 0, 33, 100], 2: [67, 0, 33, 100] });

  const beside = withPane(withPane(0, 0, 1, "right"), 1, 2, "down");
  expect(rects(beside)).toEqual({ 0: [0, 0, 50, 100], 1: [50, 0, 50, 50], 2: [50, 50, 50, 50] });

  const grid = withPane(beside, 0, 3, "up");
  expect(rects(grid)).toEqual({
    3: [0, 0, 50, 50],
    0: [0, 50, 50, 50],
    1: [50, 0, 50, 50],
    2: [50, 50, 50, 50],
  });
  expect(panesOf(grid)).toEqual([3, 0, 1, 2]);
  expect(placeLayout(grid).dividers).toHaveLength(3);
});

it("gives the room of a closed pane to its neighbours", () => {
  const beside = withPane(withPane(0, 0, 1, "right"), 1, 2, "down");
  expect(neighbourOf(beside, 2)).toBe(1);
  expect(neighbourOf(beside, 1)).toBe(2);
  expect(neighbourOf(beside, 0)).toBe(1);
  expect(withoutPane(beside, 1)).toEqual(withPane(0, 0, 2, "right"));
  // What is left of it lines up with the row it is in.
  const column = withPane(withPane(0, 0, 1, "down"), 1, 2, "right");
  expect(rects(withoutPane(column, 0)!)).toEqual({ 1: [0, 0, 50, 100], 2: [50, 0, 50, 100] });
  expect(withoutPane(0, 0)).toBeNull();
});

it("moves one divider without touching the other panes", () => {
  const row = withPane(withPane(0, 0, 1, "right"), 1, 2, "right");
  const [first] = placeLayout(row).dividers;
  const moved = withDivider(row, first!, 90);
  expect(rects(moved)).toEqual({ 0: [0, 0, 50, 100], 1: [50, 0, 17, 100], 2: [67, 0, 33, 100] });
  expect(withDivider(moved, first!, null)).toEqual(row);
});

it("drops what is damaged in a saved layout", () => {
  const grid = withPane(withPane(0, 0, 1, "right"), 1, 2, "down");
  expect(restoredLayout(JSON.parse(JSON.stringify(grid)))).toEqual(grid);
  expect(restoredLayout({ direction: "right", children: [0, 0, "x", 1], sizes: "wide" })).toEqual(
    withPane(0, 0, 1, "right"),
  );
  expect(restoredLayout({ direction: "left", children: [0, 1] })).toBeNull();
});
