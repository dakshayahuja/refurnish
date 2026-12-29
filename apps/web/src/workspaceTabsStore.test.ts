import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { selectThreadRightPanelState, useRightPanelStore } from "./rightPanelStore";
import {
  enterPanelTab,
  leavePanelTab,
  MAX_CHAT_TABS,
  panelTabId,
  useWorkspaceTabsStore,
} from "./workspaceTabsStore";

const ref = (id: string) => ({
  environmentId: EnvironmentId.make("environment-tabs"),
  threadId: ThreadId.make(id),
});
const show = (id: string, draft = false) =>
  useWorkspaceTabsStore
    .getState()
    .showChat({ threadKey: scopedThreadKey(ref(id)), draft, title: id });
const names = () =>
  useWorkspaceTabsStore
    .getState()
    .tabs.map((tab) => (tab.kind === "chat" ? tab.title : tab.surfaceId));
const panel = (id: string) =>
  selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(id));

describe("workspace tabs", () => {
  beforeEach(() => {
    useWorkspaceTabsStore.setState({ tabs: [], recentIds: [], panelView: null });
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

  it("keeps a sent draft in its place", () => {
    show("draft", true);
    show("other");
    show("draft");
    expect(names()).toEqual(["draft", "other"]);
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

  it("survives a damaged save", async () => {
    const { name, storage } = useWorkspaceTabsStore.persist.getOptions();
    const damaged = {
      tabs: [null, { kind: "chat" }, { kind: "panel", threadKey: 3 }],
      panelView: 7,
    };
    await storage!.setItem(name!, { state: damaged as never, version: 0 });
    await useWorkspaceTabsStore.persist.rehydrate();
    expect(useWorkspaceTabsStore.getState()).toMatchObject({ tabs: [], panelView: null });
  });
});
