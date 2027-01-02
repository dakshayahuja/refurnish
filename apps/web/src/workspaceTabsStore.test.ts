import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { useClosedViewStore } from "./closedViewStore";
import { selectThreadRightPanelState, useRightPanelStore } from "./rightPanelStore";
import { panesOf } from "./workspaceLayout";
import {
  chatTabId,
  enterPanelTab,
  keepUsedChat,
  leavePanelTab,
  MAX_CHAT_TABS,
  panelTabId,
  shownTab,
  paneTabs,
  takeClosedChat,
  useWorkspaceTabsStore,
} from "./workspaceTabsStore";

const ref = (id: string) => ({
  environmentId: EnvironmentId.make("environment-tabs"),
  threadId: ThreadId.make(id),
});
const preview = (id: string, draft = false) =>
  useWorkspaceTabsStore
    .getState()
    .showChat({ threadKey: scopedThreadKey(ref(id)), draft, title: id });
const show = (id: string, draft = false) => {
  preview(id, draft);
  useWorkspaceTabsStore.getState().keepTab(chatTabId(scopedThreadKey(ref(id))));
};
const names = () =>
  useWorkspaceTabsStore
    .getState()
    .tabs.map((tab) => (tab.kind === "chat" ? tab.title : tab.surfaceId));
const panel = (id: string) =>
  selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(id));

describe("workspace tabs", () => {
  beforeEach(() => {
    useWorkspaceTabsStore.setState({
      tabs: [],
      recentIds: [],
      panelViews: [],
      layout: 0,
      usedPane: 0,
      zoomed: false,
      main: null,
      closed: [],
    });
    useClosedViewStore.setState({ entries: [] });
    useRightPanelStore.setState({ byThreadKey: {} });
  });

  it("gives up the chat not used for longest, and never a terminal", () => {
    show("first");
    enterPanelTab(ref("first"), "terminal:t1", () =>
      useRightPanelStore.getState().openTerminal(ref("first"), "t1"),
    );
    for (let index = 1; index < MAX_CHAT_TABS; index++) show(`chat-${index}`);
    show("first");
    show("one-more");
    expect(names()).toHaveLength(MAX_CHAT_TABS + 1);
    expect(names()).toContain("first");
    expect(names()).toContain("terminal:t1");
    expect(names()).not.toContain("chat-1");
  });

  it("replaces the preview in its place until it is kept, split, moved or pinned", () => {
    const store = useWorkspaceTabsStore.getState();
    const key = (id: string) => scopedThreadKey(ref(id));
    preview("a");
    show("b");
    expect(names()).toEqual(["b"]);
    preview("c");
    preview("new", true);
    preview("d");
    expect(names()).toEqual(["b", "d", "new"]);
    store.moveTab(chatTabId(key("d")), chatTabId(key("new")));
    preview("e");
    store.togglePinned(chatTabId(key("e")));
    preview("f");
    store.showMain({ threadKey: key("f"), draft: false });
    store.openSplit({ threadKey: key("g"), title: "g" }, "right");
    expect(names()).toEqual(["e", "b", "new", "d", "f", "g"]);
    // Each side has a preview of its own.
    store.showMain({ threadKey: key("g"), draft: false });
    preview("h");
    preview("i");
    expect(names()).toEqual(["e", "b", "new", "d", "f", "g", "i"]);
  });

  it("keeps the chat on screen when something is sent to its side chat", () => {
    preview("main");
    useWorkspaceTabsStore
      .getState()
      .showMain({ threadKey: scopedThreadKey(ref("main")), draft: false });
    keepUsedChat(ref("side-chat"));
    preview("next");
    expect(names()).toEqual(["main", "next"]);
  });

  it("keeps the second chat's tab however many chats follow", () => {
    show("main");
    useWorkspaceTabsStore
      .getState()
      .openSplit({ threadKey: scopedThreadKey(ref("second")), title: "second" }, "right");
    for (let index = 0; index < MAX_CHAT_TABS; index++) show(`chat-${index}`);
    expect(names()).toHaveLength(MAX_CHAT_TABS);
    expect(names()).toContain("second");
    expect(names()).not.toContain("main");
  });

  it("keeps a sent draft in its place", () => {
    show("draft", true);
    show("other");
    show("draft");
    expect(names()).toEqual(["draft", "other"]);
  });

  it("moves a tab to another one's place, either way", () => {
    for (const id of ["a", "b", "c", "d"]) show(id);
    const move = (id: string, target: string) => {
      const idOf = (name: string) => chatTabId(scopedThreadKey(ref(name)));
      useWorkspaceTabsStore.getState().moveTab(idOf(id), idOf(target));
    };
    move("a", "c");
    expect(names()).toEqual(["b", "c", "a", "d"]);
    move("d", "b");
    expect(names()).toEqual(["d", "b", "c", "a"]);
    move("d", "closed meanwhile");
    expect(names()).toEqual(["d", "b", "c", "a"]);
  });

  it("brings closed chats back where they were, in turn with closed panel tabs", () => {
    const idOf = (name: string) => chatTabId(scopedThreadKey(ref(name)));
    const { closeChats } = useWorkspaceTabsStore.getState();
    const take = () => {
      const tab = takeClosedChat((closed) => closed.title !== "discarded");
      return tab?.title ?? null;
    };
    for (const id of ["a", "b", "c", "d", "discarded"]) show(id);
    closeChats([idOf("b"), idOf("c")]);
    const view = useClosedViewStore
      .getState()
      .remember({ kind: "panel-tab", threadRef: ref("a"), surface: { id: "diff", kind: "diff" } });
    closeChats([idOf("a"), idOf("discarded")]);
    expect(names()).toEqual(["d"]);
    expect(take()).toBe("a");
    // The panel tab was closed before "a" and after "c".
    expect(take()).toBeNull();
    useClosedViewStore.getState().remove(view);
    expect(take()).toBe("c");
    show("b");
    expect(take()).toBeNull();
    expect(names()).toEqual(["a", "c", "d", "b"]);
  });

  it("keeps pinned tabs first, and out of the limit", () => {
    const idOf = (name: string) => chatTabId(scopedThreadKey(ref(name)));
    const { togglePinned, moveTab } = useWorkspaceTabsStore.getState();
    for (const id of ["a", "b", "c"]) show(id);
    togglePinned(idOf("c"));
    togglePinned(idOf("b"));
    expect(names()).toEqual(["c", "b", "a"]);
    moveTab(idOf("a"), idOf("c"));
    expect(names()).toEqual(["c", "b", "a"]);
    moveTab(idOf("b"), idOf("c"));
    expect(names()).toEqual(["b", "c", "a"]);
    for (let index = 0; index < MAX_CHAT_TABS; index++) show(`chat-${index}`);
    expect(names().slice(0, 3)).toEqual(["b", "c", "chat-0"]);
    togglePinned(idOf("b"));
    togglePinned(idOf("c"));
    show("last");
    expect(names()).toHaveLength(MAX_CHAT_TABS);
  });

  it("puts a closed panel back closed, and at its normal size", () => {
    enterPanelTab(ref("a"), "terminal:t1", () =>
      useRightPanelStore.getState().openTerminal(ref("a"), "t1"),
    );
    expect(panel("a")).toMatchObject({ isOpen: true, maximized: true });
    leavePanelTab(scopedThreadKey(ref("a")));
    expect(panel("a").isOpen).toBe(false);
    expect(panel("a").maximized).toBeUndefined();
  });

  it("puts back the tab the panel showed", () => {
    useRightPanelStore.getState().open(ref("a"), "diff");
    enterPanelTab(ref("a"), "terminal:t1", () =>
      useRightPanelStore.getState().openTerminal(ref("a"), "t1"),
    );
    enterPanelTab(ref("a"), "terminal:t2", () =>
      useRightPanelStore.getState().openTerminal(ref("a"), "t2"),
    );
    leavePanelTab(scopedThreadKey(ref("a")));
    expect(panel("a")).toMatchObject({ isOpen: true, activeSurfaceId: "diff" });
    expect(panel("a").maximized).toBeUndefined();
  });

  it("restores a panel whose tab closed", () => {
    enterPanelTab(ref("a"), "terminal:t1", () =>
      useRightPanelStore.getState().openTerminal(ref("a"), "t1"),
    );
    useRightPanelStore.getState().closeSurface(ref("a"), "terminal:t1");
    leavePanelTab(scopedThreadKey(ref("a")));
    expect(panel("a").maximized).toBeUndefined();
    expect(panelTabId(scopedThreadKey(ref("a")), "terminal:t1")).toContain("terminal:t1");
  });

  const key = (id: string) => scopedThreadKey(ref(id));
  const store = () => useWorkspaceTabsStore.getState();
  const route = (id: string, draft = false) => {
    store().showMain({ threadKey: key(id), draft });
    show(id, draft);
  };
  const sides = () =>
    panesOf(store().layout).map((pane) =>
      paneTabs(store().tabs, pane).map((tab) => (tab.kind === "chat" ? tab.title : "panel")),
    );
  const shown = () => panesOf(store().layout).map((pane) => shownTab(store(), pane)?.threadKey);
  const save = async (state: object) => {
    const { name, storage } = useWorkspaceTabsStore.persist.getOptions();
    await storage!.setItem(name!, { state: state as never, version: 0 });
    await useWorkspaceTabsStore.persist.rehydrate();
  };

  it("gives each side its own tabs, and one of them on screen", () => {
    for (const id of ["a", "b", "c"]) route(id);
    store().openSplit({ threadKey: key("c"), title: "c" }, "down");
    // The chat the route names takes the side in use along.
    expect(store()).toMatchObject({ layout: { direction: "down", sizes: [50, 50] }, usedPane: 1 });
    expect(sides()).toEqual([["a", "b"], ["c"]]);
    expect(shown()).toEqual([key("b"), key("c")]);

    route("d", true);
    route("a");
    expect(sides()).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(shown()).toEqual([key("a"), key("d")]);
    expect(store().usedPane).toBe(0);

    // Dropped in the background, it goes where it is put and stays out of sight.
    store().addChatTab(
      { threadKey: key("c"), title: "c" },
      { pane: 0, beforeId: chatTabId(key("b")) },
    );
    expect(sides()).toEqual([["a", "c", "b"], ["d"]]);
    expect(shown()).toEqual([key("a"), key("d")]);
  });

  it("moves a thread's tabs together, and ends the split with the last tab of a side", () => {
    for (const id of ["a", "b"]) route(id);
    enterPanelTab(ref("b"), "terminal:t1", () =>
      useRightPanelStore.getState().openTerminal(ref("b"), "t1"),
    );
    store().openSplit({ threadKey: key("b"), title: "b" }, "right");
    expect(sides()).toEqual([["a"], ["b", "panel"]]);
    store().moveToPane(panelTabId(key("b"), "terminal:t1"), 0, chatTabId(key("a")));
    expect(sides()).toEqual([["b", "panel", "a"]]);
    expect(store()).toMatchObject({ layout: 0, usedPane: 0 });

    store().openSplit({ threadKey: key("b"), title: "b" }, "right");
    store().closeChats([chatTabId(key("a"))]);
    expect(sides()).toEqual([["b", "panel"]]);
    // Its pane is gone, so it comes back in the one that is left.
    takeClosedChat(() => true);
    expect(sides()).toEqual([["b", "panel", "a"]]);
  });

  it("splits any pane, up to four, and hands a closed one's tabs to its neighbour", () => {
    for (const id of ["a", "b", "c", "d", "e"]) route(id);
    store().openSplit({ threadKey: key("b"), title: "b" }, "right");
    store().openSplit({ threadKey: key("c"), title: "c" }, "down", 1);
    store().openSplit({ threadKey: key("d"), title: "d" }, "left", 0);
    expect(sides()).toEqual([["d"], ["a", "e"], ["b"], ["c"]]);
    store().openSplit({ threadKey: key("a"), title: "a" }, "right", 1);
    expect(sides()).toEqual([["d"], ["a", "e"], ["b"], ["c"]]);
    // Its own pane goes, so this one only moves.
    store().openSplit({ threadKey: key("d"), title: "d" }, "down", 0);
    expect(sides()).toEqual([["a", "e"], ["d"], ["b"], ["c"]]);

    useWorkspaceTabsStore.setState({ zoomed: true });
    store().closePane(1);
    expect(sides()).toEqual([["a", "e"], ["d"], ["c", "b"]]);
    expect(shown().at(-1)).toBe(key("c"));
    expect(store().zoomed).toBe(false);
  });

  it("keeps both sides of a split saved before there could be more", async () => {
    const chat = (id: string, second = false) => ({
      kind: "chat",
      threadKey: key(id),
      title: id,
      draft: false,
      ...(second && { second }),
    });
    const view = { threadKey: key("a"), surfaceId: "diff", restore: { isOpen: true } };
    await save({
      tabs: [chat("a"), chat("b", true), chat("c")],
      recentIds: ["b", "a"].map((id) => chatTabId(key(id))),
      panelViews: [view],
      split: { direction: "down", size: 40 },
    });
    expect(sides()).toEqual([["a", "c"], ["b"]]);
    expect(shown()).toEqual([key("a"), key("b")]);
    expect(store()).toMatchObject({
      layout: { direction: "down", sizes: [60, 40] },
      panelViews: [view],
    });
  });

  it("survives a damaged save", async () => {
    await save({
      tabs: [null, { kind: "chat" }, { kind: "panel", threadKey: 3 }],
      panelViews: [7],
      layout: { direction: "right", children: "wide" },
    });
    expect(store()).toMatchObject({ tabs: [], panelViews: [], layout: 0 });
    await save({
      tabs: [{ kind: "chat", threadKey: key("a"), pane: 9 }],
      layout: { direction: "right", children: [3, 4], sizes: [50, 50] },
    });
    expect(store()).toMatchObject({ tabs: [{ pane: 3 }], layout: 3, usedPane: 3 });
  });
});
