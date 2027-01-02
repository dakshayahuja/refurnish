import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { rightPanelHalves } from "./rightPanelSplit";
import {
  migratePersistedRightPanelState,
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  selectUsedRightPanelSurface,
  useRightPanelStore,
  withoutConversationSurfaces,
} from "./rightPanelStore";

const ref = scopeThreadRef(EnvironmentId.make("env"), ThreadId.make("main"));
const store = () => useRightPanelStore.getState();
const panel = () => selectThreadRightPanelState(store().byThreadKey, ref);
const halves = () => {
  const { top, bottom } = rightPanelHalves(panel());
  return [top.map(({ id }) => id), bottom?.surfaces.map(({ id }) => id) ?? null];
};
const shown = () => [
  selectActiveRightPanelSurface(store().byThreadKey, ref)?.id,
  rightPanelHalves(panel()).bottom?.active.id,
];
const used = () => selectUsedRightPanelSurface(store().byThreadKey, ref)?.id;
const open = (...names: string[]) =>
  names.forEach((name) => store().openThread(ref, ThreadId.make(name)));
const toBottom = (...names: string[]) =>
  store().moveToHalf(
    ref,
    names.map((name) => `thread:${name}`),
    "bottom",
  );

beforeEach(() => {
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
});

describe("a split right panel", () => {
  it("shows two of three side chats at once, and moves each between the halves", () => {
    open("a", "b", "c");
    toBottom("c");
    expect(halves()).toEqual([["thread:a", "thread:b"], ["thread:c"]]);
    expect(shown()).toEqual(["thread:b", "thread:c"]);
    expect(used()).toBe("thread:c");

    store().moveToHalf(ref, ["thread:a"], "bottom", "thread:c");
    expect(halves()).toEqual([["thread:b"], ["thread:a", "thread:c"]]);
    expect(shown()).toEqual(["thread:b", "thread:a"]);

    store().moveToHalf(ref, ["thread:a"], "top", "thread:b");
    expect(halves()).toEqual([["thread:a", "thread:b"], ["thread:c"]]);
    expect(shown()).toEqual(["thread:a", "thread:c"]);
    expect(used()).toBe("thread:a");
  });

  it("ends with the last tab of either half", () => {
    open("a", "b");
    toBottom("b");
    store().moveToHalf(ref, ["thread:b"], "top");
    expect(panel().bottom).toBeUndefined();
    expect(used()).toBe("thread:b");

    toBottom("b");
    store().closeSurface(ref, "thread:b");
    expect(panel()).toMatchObject({ isOpen: true, activeSurfaceId: "thread:a" });
    expect(panel().bottom).toBeUndefined();

    open("b");
    toBottom("b");
    store().closeSurface(ref, "thread:a");
    expect(panel()).toMatchObject({ isOpen: true, activeSurfaceId: "thread:b" });
    expect(panel().bottom).toBeUndefined();

    // The only tab has no half to leave behind, and only side chats go below.
    toBottom("b");
    expect(panel().bottom).toBeUndefined();
    store().openTerminal(ref, "term-1");
    store().moveToHalf(ref, ["terminal:term-1"], "bottom");
    expect(panel().bottom).toBeUndefined();
  });

  it("falls back to a tab of the same half when the shown one closes", () => {
    open("a", "b", "c", "d");
    toBottom("b", "d");
    expect(halves()).toEqual([
      ["thread:a", "thread:c"],
      ["thread:b", "thread:d"],
    ]);
    store().activateSurface(ref, "thread:c");
    // Its neighbours in the whole list are both below.
    store().closeSurface(ref, "thread:c");
    expect(shown()).toEqual(["thread:a", "thread:b"]);
    store().closeSurface(ref, "thread:b");
    expect(shown()).toEqual(["thread:a", "thread:d"]);
  });

  it("knows which half is in use", () => {
    open("a", "b");
    toBottom("b");
    // Already the one shown above, so only the half changes.
    store().activateSurface(ref, "thread:a");
    expect(used()).toBe("thread:a");
    store().activateSurface(ref, "thread:b");
    expect([used(), ...shown()]).toEqual(["thread:b", "thread:a", "thread:b"]);

    store().openFile(ref, "README.md");
    expect(used()).toBe(panel().activeSurfaceId);
    expect(shown()[1]).toBe("thread:b");

    // Opened again, it is already the one shown above.
    for (const open of [
      () => store().openFile(ref, "README.md"),
      () => store().openTerminal(ref, "term-1"),
      () => store().splitTerminal(ref, "terminal:term-1", "term-2"),
      () => store().activateTerminal(ref, "terminal:term-1", "term-1"),
    ]) {
      open();
      store().takeHalf(ref, "bottom");
      open();
      expect(used()).toBe(panel().activeSurfaceId);
    }

    // An agent opening a page, or one that closes, leaves the user where they type.
    store().takeHalf(ref, "bottom");
    store().reconcileBrowserSurfaces(ref, ["tab-1"]);
    store().revealSurface(ref, "browser:tab-1");
    expect([used(), shown()[0]]).toEqual(["thread:b", "browser:tab-1"]);
    store().reconcileBrowserSurfaces(ref, []);
    expect([used(), shown()[1]]).toEqual(["thread:b", "thread:b"]);

    const before = store().byThreadKey;
    store().takeHalf(ref, "bottom");
    expect(store().byThreadKey).toBe(before);
  });

  it("comes back after a reload, and after an update that reads old tabs", async () => {
    open("a", "b");
    toBottom("b");
    store().resizeBottom(ref, 40);
    const saved = panel();
    const { storage, name } = useRightPanelStore.persist.getOptions();
    const persisted = await storage!.getItem(name!);
    useRightPanelStore.setState(useRightPanelStore.getInitialState());
    await storage!.setItem(name!, persisted!);
    await useRightPanelStore.persist.rehydrate();
    expect(panel()).toEqual(saved);
    expect(panel().bottom?.size).toBe(40);

    const key = scopedThreadKey(ref);
    const migrate = (state: object) =>
      migratePersistedRightPanelState({ byThreadKey: { [key]: state } }).byThreadKey[key]!;
    expect(migrate(saved)).toEqual(saved);
    // Saved before the panel could split.
    const { bottom: _bottom, ...old } = saved;
    expect(migrate(old)).toEqual(old);
    expect(migrate({ ...saved, bottom: { surfaceIds: ["thread:gone"] } })).toEqual(old);
  });

  it("is left out where the thread has its own window", () => {
    open("a", "b");
    store().openTerminal(ref, "term-1");
    toBottom("b");
    const shownThere = withoutConversationSurfaces(panel());
    expect(rightPanelHalves(shownThere)).toEqual({ top: shownThere.surfaces, bottom: null });
  });
});
