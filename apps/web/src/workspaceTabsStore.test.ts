import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { useClosedViewStore } from "./closedViewStore";
import { selectThreadRightPanelState, useRightPanelStore } from "./rightPanelStore";
import {
  chatTabId,
  enterPanelTab,
  keepUsedChat,
  leavePanelTab,
  MAX_CHAT_TABS,
  panelTabId,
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
      panelView: null,
      split: null,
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
    store.showMain({ threadKey: key("g"), draft: false });
    preview("h");
    expect(names()).toEqual(["e", "b", "new", "d", "f", "g", "h"]);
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
    leavePanelTab();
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
    leavePanelTab();
    expect(panel("a")).toMatchObject({ isOpen: true, activeSurfaceId: "diff" });
    expect(panel("a").maximized).toBeUndefined();
  });

  it("restores a panel whose tab closed", () => {
    enterPanelTab(ref("a"), "terminal:t1", () =>
      useRightPanelStore.getState().openTerminal(ref("a"), "t1"),
    );
    useRightPanelStore.getState().closeSurface(ref("a"), "terminal:t1");
    leavePanelTab();
    expect(panel("a").maximized).toBeUndefined();
    expect(panelTabId(scopedThreadKey(ref("a")), "terminal:t1")).toContain("terminal:t1");
  });

  it("trades the two chats, and ends the split when a draft would become the second", () => {
    const key = (id: string) => scopedThreadKey(ref(id));
    const store = () => useWorkspaceTabsStore.getState();
    store().showMain({ threadKey: key("a"), draft: false });
    show("a");
    store().openSplit({ threadKey: key("b"), title: "b" }, "down");
    expect(store().recentIds.at(-1)).toContain("a");
    store().showMain({ threadKey: key("b"), draft: false });
    expect(store().split).toEqual({ threadKey: key("a"), direction: "down", size: 50 });
    store().showMain({ threadKey: key("draft"), draft: true });
    expect(store().split?.threadKey).toBe(key("a"));
    store().showMain({ threadKey: key("a"), draft: false });
    expect(store().split).toBeNull();
  });

  it("survives a damaged save", async () => {
    const { name, storage } = useWorkspaceTabsStore.persist.getOptions();
    const damaged = {
      tabs: [null, { kind: "chat" }, { kind: "panel", threadKey: 3 }],
      panelView: 7,
      split: { threadKey: "x", size: "wide" },
    };
    await storage!.setItem(name!, { state: damaged as never, version: 0 });
    await useWorkspaceTabsStore.persist.rehydrate();
    expect(useWorkspaceTabsStore.getState()).toMatchObject({
      tabs: [],
      panelView: null,
      split: null,
    });
  });
});
