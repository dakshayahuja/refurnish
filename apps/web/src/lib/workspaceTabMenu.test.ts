import type { ContextMenuItem, LocalApi } from "@t3tools/contracts/ipc";
import { mSource } from "gt-react";
import { expect, it } from "vite-plus/test";

import { showWithWorkspaceItems } from "./workspaceTabMenu";

const MENU: ReadonlyArray<ContextMenuItem> = [
  { id: "pin", label: "Pin" },
  { id: "popout", label: "Pop out into window", separatorBefore: true },
  { id: "copy", label: "Copy" },
  { id: "archive", label: "Archive", separatorBefore: true },
];

function shown(onScreen: string | null | undefined) {
  let items: ReadonlyArray<ContextMenuItem> = [];
  const api = {
    contextMenu: {
      show: async (next: ReadonlyArray<ContextMenuItem>) => {
        items = next;
        return null;
      },
    },
  } as unknown as LocalApi;
  void showWithWorkspaceItems(api, onScreen, mSource)(MENU);
  return items;
}

const names = (items: ReadonlyArray<ContextMenuItem>) =>
  items.map((item) => (item.separatorBefore ? "| " : "") + item.id);

it("holds the tab, the splits and the pop-out in one Open submenu", () => {
  const items = shown("thread");
  expect(names(items)).toEqual(["pin", "| workspace:open", "copy", "| archive"]);
  expect(names(items[1]!.children!)).toEqual([
    "workspace:tab",
    "workspace:right",
    "workspace:down",
    "popout",
  ]);
});

it("leaves the splits out with no chat on screen, and a phone's menu as it is", () => {
  const open = shown(null).find((item) => item.id === "workspace:open");
  expect(names(open!.children!)).toEqual(["workspace:tab", "popout"]);
  expect(shown(undefined)).toBe(MENU);
});
