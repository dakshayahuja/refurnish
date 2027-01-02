import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { isMacPlatform } from "~/lib/utils";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import {
  finalizePromotedDraftThreadByRef,
  markPromotedDraftThreadByRef,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import { useClosedViewStore } from "~/closedViewStore";
import { useWorkspaceTabsStore } from "~/workspaceTabsStore";
import {
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  dispatchedCommands,
  installFakeEnvironment,
  publishDeleted,
  publishSettled,
  publishThread,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, render } from "../../test/render";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- fakeEnvironment plugs in at the socket, as in the ChatView tests
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const nav = () => page.getByRole("navigation", { name: "Open tabs", exact: true });
const tab = (name: string) => nav().getByRole("button", { name, exact: true });
/** In the first bar, or the only one. */
const tabNames = () => tabNamesOf(document.querySelector("[data-workspace-tabs]"));
const tabNamesOf = (strip: Element | null) =>
  [...(strip?.querySelectorAll("[data-active-workspace-tab] .truncate") ?? [])].map(
    (element) => element.textContent,
  );
const activeTab = () =>
  document.querySelector("[data-workspace-tabs] [aria-current]")?.textContent ?? null;
const chatHidden = () =>
  document.querySelector<HTMLElement>("[data-chat-column]")?.dataset.chatColumnMaximizedAway;
const row = (id: string) =>
  page.elementLocator(document.querySelector(`[data-thread-item$="${id}"]`)!);
/** Opens it in a tab that lasts. */
const clickRow = (id: string) => userEvent.dblClick(row(id));
const previewTabs = () =>
  [...document.querySelectorAll("[data-workspace-tabs] .italic")].map(
    (element) => element.textContent,
  );

/** A Codex login with these percentages used in its session and weekly windows. */
const codexAccount = (
  instanceId: string,
  displayName: string | undefined,
  used: readonly [session: number, weekly: number],
  resetsAt: string | null = "2099-01-01T00:00:00.000Z",
) => ({
  ...CODEX_PROVIDER,
  instanceId,
  ...(displayName !== undefined && {
    displayName,
    auth: { status: "authenticated" as const, email: `${displayName}@example.com` },
  }),
  usageLimits: {
    checkedAt: "2026-01-01T00:00:00.000Z",
    windows: (["session", "weekly"] as const).map((kind, index) => ({
      id: kind,
      kind,
      label: kind === "session" ? "Session" : "Weekly",
      usedPercent: used[index]!,
      windowDurationMins: kind === "session" ? 300 : 10_080,
      ...(resetsAt !== null && { resetsAt }),
    })),
  },
});

async function openApp({
  path = `/${ENVIRONMENT_ID}/alpha`,
  width = 1280,
  saved = {
    tabs: [],
    recentIds: [],
    panelViews: [],
    layout: 0,
    usedPane: 0,
    zoomed: false,
    main: null,
    picking: null,
    closed: [],
  },
  panels = {},
  threads = ["alpha", "beta", "gamma"].map((name) => threadWithHistory(name, 1)),
  providers = [codexAccount(CODEX_PROVIDER.instanceId, undefined, [100, 100])],
  preview = false,
}: {
  /** Leaves the first chat as a preview. */
  preview?: boolean;
  path?: string;
  width?: number;
  saved?: Partial<ReturnType<typeof useWorkspaceTabsStore.getState>>;
  panels?: ReturnType<typeof useRightPanelStore.getState>["byThreadKey"];
  threads?: Parameters<typeof installFakeEnvironment>[0];
  providers?: ReturnType<typeof codexAccount>[];
} = {}) {
  useWorkspaceTabsStore.setState(saved);
  useRightPanelStore.setState({ byThreadKey: panels });
  useClosedViewStore.setState({ entries: [] });
  useComposerDraftStore.setState(useComposerDraftStore.getInitialState());
  await page.viewport(width, 800);
  const environment = installFakeEnvironment(threads, {
    acceptCommands: true,
    providers,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    confirmTerminalClose: false,
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  const app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByTestId("composer-editor").first()).toBeInTheDocument();
  await expect.element(page.getByText("render", { exact: true }).first()).toBeInTheDocument();
  if (!preview) {
    const { tabs, keepTab } = useWorkspaceTabsStore.getState();
    await act(() => tabs.forEach((entry) => keepTab(entry.id)));
  }
  return {
    router,
    [Symbol.asyncDispose]: async () => {
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
    },
  };
}

async function newTerminal() {
  await userEvent.click(nav().getByRole("button", { name: "New tab" }));
  await userEvent.click(page.getByRole("menuitem", { name: "New terminal" }));
  await expect.poll(activeTab).toMatch(/^Terminal \d+$/);
  return activeTab()!;
}

it("opens each chat in its own tab, switches between them, and closes to a neighbour", async () => {
  await using app = await openApp();
  await expect.poll(tabNames).toEqual(["Thread alpha"]);
  await clickRow("beta");
  await clickRow("gamma");
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread beta", "Thread gamma"]);

  await userEvent.click(tab("Thread beta"));
  await expect.poll(activeTab).toBe("Thread beta");
  expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/beta`);

  await userEvent.click(nav().getByRole("button", { name: "Close Thread beta" }));
  await expect.poll(activeTab).toBe("Thread gamma");
  expect(tabNames()).toEqual(["Thread alpha", "Thread gamma"]);
  // The thread itself stays.
  expect(document.querySelector('[data-thread-item$="beta"]')).not.toBeNull();

  // Closing the last tab leaves a new chat, not a dead page.
  await userEvent.click(nav().getByRole("button", { name: "Close Thread alpha" }));
  await userEvent.click(nav().getByRole("button", { name: "Close Thread gamma" }));
  await expect.poll(tabNames).toEqual(["New thread"]);
});

it("replaces the preview tab with each chat opened, until one is kept", async () => {
  await using app = await openApp({ preview: true });
  await expect.poll(previewTabs).toEqual(["Thread alpha"]);
  await userEvent.click(row("beta"));
  await expect.poll(tabNames).toEqual(["Thread beta"]);
  await userEvent.click(row("gamma"));
  await expect.poll(tabNames).toEqual(["Thread gamma"]);
  expect(previewTabs()).toEqual(["Thread gamma"]);

  // Double-clicking the tab keeps it, and the next chat gets a tab of its own.
  await userEvent.dblClick(tab("Thread gamma"));
  await expect.poll(previewTabs).toEqual([]);
  await userEvent.click(row("alpha"));
  await expect.poll(tabNames).toEqual(["Thread gamma", "Thread alpha"]);
  expect(previewTabs()).toEqual(["Thread alpha"]);

  // So does double-clicking a thread in the sidebar, which no longer renames it.
  await userEvent.dblClick(row("beta"));
  await expect.poll(activeTab).toBe("Thread beta");
  await expect.poll(previewTabs).toEqual([]);
  expect(tabNames()).toEqual(["Thread gamma", "Thread beta"]);
  expect(document.querySelector("[data-thread-item] input")).toBeNull();

  // Sending a prompt keeps it too.
  await userEvent.click(row("alpha"));
  await expect.poll(previewTabs).toEqual(["Thread alpha"]);
  await expect.poll(() => app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/alpha`);
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("hello{Enter}");
  await expect.poll(previewTabs).toEqual([]);
  expect(tabNames()).toEqual(["Thread gamma", "Thread beta", "Thread alpha"]);
});

it("reorders tabs by dragging, without opening the dragged one", async () => {
  await using _app = await openApp();
  await clickRow("beta");
  await clickRow("gamma");
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread beta", "Thread gamma"]);
  await userEvent.dragAndDrop(tab("Thread alpha"), tab("Thread gamma"), { steps: 8 });
  await expect.poll(tabNames).toEqual(["Thread beta", "Thread gamma", "Thread alpha"]);
  expect(activeTab()).toBe("Thread gamma");
  // dnd-kit swallows clicks for 50 ms after a drop.
  await expect
    .poll(async () => {
      await userEvent.click(tab("Thread alpha"));
      return activeTab();
    })
    .toBe("Thread alpha");
});

it("shows a terminal as a tab of its own and gives the chat back", async () => {
  await using app = await openApp();
  await newTerminal();
  expect(chatHidden()).toBe("true");
  expect(document.querySelector("[data-right-panel-tabbar]")!.checkVisibility()).toBe(false);

  // From another chat straight to the terminal, and back by the tab.
  await clickRow("beta");
  await expect.poll(activeTab).toBe("Thread beta");
  await expect.poll(chatHidden).toBe("false");
  await userEvent.click(tab("Terminal 1"));
  await expect.poll(activeTab).toBe("Terminal 1");
  expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/alpha`);
  await userEvent.click(tab("Thread alpha"));
  await expect.poll(activeTab).toBe("Thread alpha");
  await expect.poll(chatHidden).toBe("false");

  // The thread's sidebar row shows its chat, also while its terminal fills the workspace.
  await userEvent.click(tab("Terminal 1"));
  await expect.poll(chatHidden).toBe("true");
  await clickRow("alpha");
  await expect.poll(chatHidden).toBe("false");

  await userEvent.click(tab("Terminal 1"));
  await expect.poll(activeTab).toBe("Terminal 1");
  await userEvent.click(nav().getByRole("button", { name: "Close Terminal 1" }));
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread beta"]);
  await expect.poll(activeTab).toBe("Thread alpha");
  await expect.poll(chatHidden).toBe("false");
});

it("moves a terminal tab beside its chat, and a side panel tab up", async () => {
  // The terminal the test before closed keeps its number in its own thread.
  await using _app = await openApp({ path: `/${ENVIRONMENT_ID}/gamma` });
  await newTerminal();
  await userEvent.click(tab("Terminal 1"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Move to side panel" }));
  await expect.poll(tabNames).toEqual(["Thread gamma"]);
  expect(chatHidden()).toBe("false");
  expect(document.querySelector("[data-right-panel-tabbar]")!.checkVisibility()).toBe(true);

  await userEvent.click(nav().getByRole("button", { name: "New tab" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Terminal 1" }));
  await expect.poll(activeTab).toBe("Terminal 1");
  expect(chatHidden()).toBe("true");
});

it("reopens the same tabs after a reload", async () => {
  let stored = "";
  {
    await using _app = await openApp();
    await clickRow("beta");
    await newTerminal();
    stored = localStorage.getItem("classic:workspace-tabs")!;
  }
  useWorkspaceTabsStore.setState({ tabs: [], recentIds: [], panelViews: [] });
  // What a reload reads back.
  const { byThreadKey: panels } = useRightPanelStore.getState();
  localStorage.setItem("classic:workspace-tabs", stored);
  await useWorkspaceTabsStore.persist.rehydrate();
  const { tabs, recentIds, panelViews } = useWorkspaceTabsStore.getState();
  await using _app = await openApp({
    path: `/${ENVIRONMENT_ID}/beta`,
    saved: { tabs, recentIds, panelViews },
    panels,
  });
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread beta", "Terminal 1"]);
  await expect.poll(activeTab).toBe("Terminal 1");
  await userEvent.click(tab("Thread beta"));
  await expect.poll(chatHidden).toBe("false");
});

const SECOND = '[aria-label="Chat 2"]';
const secondChat = () => page.getByRole("region", { name: "Chat 2" });
const secondNav = () => secondChat().getByRole("navigation");
const secondTab = (name: string) => secondNav().getByRole("button", { name, exact: true });
const secondTabs = () => tabNamesOf(document.querySelector(`${SECOND} [data-workspace-tabs]`));
const path = (app: Awaited<ReturnType<typeof openApp>>) =>
  app.router.state.location.pathname.split("/").at(-1);
const secondTitle = () =>
  document.querySelector(`${SECOND} [data-chat-header] h2`)?.textContent ?? null;
const mainComposer = () => document.querySelector("[data-testid='composer-editor']");
/** Picks an item of the Open submenu in a chat's sidebar menu. */
const rowMenu = async (id: string, item: string) => {
  await userEvent.click(
    page.elementLocator(document.querySelector(`[data-thread-item$="${id}"]`)!),
    { button: "right" },
  );
  await userEvent.hover(page.getByRole("menuitem", { name: "Open", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: item }));
};

it("lets the message box grow to 40% of the window, and less in stacked chats", async () => {
  await using _app = await openApp();
  await page.viewport(1280, 900);
  const maxHeight = () => getComputedStyle(mainComposer()!).maxHeight;
  await expect.poll(maxHeight).toBe("360px");
  await rowMenu("beta", "Split down");
  await expect.poll(maxHeight).toBe("208px");
});

it("gives each side its own tabs, and a click changes only its own side", async () => {
  await using app = await openApp();
  await expect.poll(tabNames).toEqual(["Thread alpha"]);
  const composer = mainComposer();
  await rowMenu("beta", "Split right");
  await expect.poll(secondTitle).toBe("Thread beta");
  await expect.element(secondChat().getByTestId("composer-editor")).toHaveFocus();
  // The first chat keeps its place and its editor, and the route goes to the side in use.
  expect(mainComposer()).toBe(composer);
  expect([tabNames(), secondTabs()]).toEqual([["Thread alpha"], ["Thread beta"]]);
  await expect.poll(() => path(app)).toBe("beta");

  // Its panel buttons stay on its own side.
  const pane = document.querySelector(SECOND)!;
  const controls = document.querySelector("[data-workspace-titlebar-controls]")!;
  await expect
    .poll(() => controls.getBoundingClientRect().right <= pane.getBoundingClientRect().left)
    .toBe(true);

  // A chat opens on the side in use, and the other side stays as it is.
  await clickRow("gamma");
  await expect.poll(secondTitle).toBe("Thread gamma");
  expect([tabNames(), secondTabs()]).toEqual([["Thread alpha"], ["Thread beta", "Thread gamma"]]);
  await userEvent.click(tab("Thread alpha"));
  await expect.poll(() => path(app)).toBe("alpha");
  await userEvent.click(secondTab("Thread beta"));
  await expect.poll(secondTitle).toBe("Thread beta");
  await expect.poll(() => path(app)).toBe("beta");
  expect(activeTab()).toBe("Thread alpha");
  expect(mainComposer()).toBe(composer);

  await userEvent.click(secondNav().getByRole("button", { name: "Move below" }));
  await expect
    .poll(
      () =>
        document.querySelector(SECOND)!.getBoundingClientRect().top >
        mainComposer()!.getBoundingClientRect().top,
    )
    .toBe(true);
  // All tabs stay, and so does the chat next to it.
  await userEvent.click(secondNav().getByRole("button", { name: "Close split" }));
  await expect.poll(secondTitle).toBeNull();
  expect(tabNames()).toEqual(["Thread alpha", "Thread beta", "Thread gamma"]);
  expect(activeTab()).toBe("Thread alpha");
  await expect.poll(() => path(app)).toBe("alpha");
});

it("goes to the side where a chat is open, and types there", async () => {
  await using app = await openApp();
  await rowMenu("beta", "Split right");
  await clickRow("gamma");
  await expect.poll(secondTabs).toEqual(["Thread beta", "Thread gamma"]);
  const second = secondChat().getByTestId("composer-editor");
  const first = page.getByTestId("composer-editor").first();
  await userEvent.click(first);
  await expect.poll(() => path(app)).toBe("alpha");

  // The one on screen there, from the sidebar.
  await userEvent.click(row("gamma"));
  await expect.poll(() => path(app)).toBe("gamma");
  await expect.element(second).toHaveFocus();
  await userEvent.keyboard("sidebar");
  await expect.element(second).toHaveTextContent("sidebar");

  // One behind it, from the search.
  await userEvent.click(first);
  await userEvent.keyboard("{ControlOrMeta>}k{/ControlOrMeta}");
  await userEvent.fill(page.getByRole("dialog").getByRole("combobox"), "Thread beta");
  await userEvent.click(page.getByRole("option", { name: /Thread beta/ }).first());
  await expect.poll(secondTitle).toBe("Thread beta");
  await expect.element(second).toHaveFocus();
  await userEvent.keyboard("search");
  await expect.element(second).toHaveTextContent("search");
  expect(activeTab()).toBe("Thread alpha");
  expect(first.element().textContent).toBe("");
});

it("opens a new chat on the side of the button, and keeps it there when it is sent", async () => {
  await using app = await openApp();
  await rowMenu("beta", "Split right");
  await expect.poll(secondTitle).toBe("Thread beta");
  await userEvent.click(tab("Thread alpha"));
  await expect.poll(() => path(app)).toBe("alpha");
  await userEvent.click(secondNav().getByRole("button", { name: "New tab" }));
  await userEvent.click(page.getByRole("menuitem", { name: "New chat" }));
  await expect.poll(secondTabs).toEqual(["Thread beta", "New thread"]);
  expect([tabNames(), activeTab()]).toEqual([["Thread alpha"], "Thread alpha"]);
  const second = secondChat().getByTestId("composer-editor");
  await expect.element(second).toHaveFocus();
  await userEvent.keyboard("start on the right");

  // Its text stays in sight while the other side is in use, and behind another tab.
  await userEvent.click(page.getByTestId("composer-editor").first());
  await expect.poll(() => path(app)).toBe("alpha");
  await expect.element(second).toHaveTextContent("start on the right");
  await userEvent.click(secondTab("Thread beta"));
  await expect.poll(secondTitle).toBe("Thread beta");
  await userEvent.click(secondTab("New thread"));
  await expect.element(second).toHaveTextContent("start on the right");

  const editor = second.element();
  const [draft] = Object.values(useComposerDraftStore.getState().draftThreadsByThreadKey);
  const ref = scopeThreadRef(draft!.environmentId, draft!.threadId);
  markPromotedDraftThreadByRef(ref);
  await userEvent.click(page.getByTestId("composer-editor").first());
  await expect.poll(() => path(app)).toBe("alpha");
  await act(() => publishThread({ ...threadWithHistory(ref.threadId, 1), title: "Sent" }));
  await expect.poll(secondTabs).toEqual(["Thread beta", "Sent"]);
  await act(() => finalizePromotedDraftThreadByRef(ref));
  // The same chat goes on, and the route stays with the side in use.
  expect(second.element()).toBe(editor);
  expect(secondTitle()).toBe("Sent");
  expect([tabNames(), path(app)]).toEqual([["Thread alpha"], "alpha"]);
});

it("shows a terminal on each side, and both sides come back after a reload", async () => {
  let stored = "";
  const terminal = async (bar: ReturnType<typeof nav>) => {
    await userEvent.click(bar.getByRole("button", { name: "New tab" }));
    await userEvent.click(page.getByRole("menuitem", { name: "New terminal" }));
  };
  const shownTabs = () =>
    [...document.querySelectorAll("[data-workspace-tabs] [aria-current]")].map(
      (element) => element.textContent,
    );
  {
    await using _app = await openApp();
    await rowMenu("beta", "Split right");
    await expect.poll(secondTitle).toBe("Thread beta");
    await terminal(nav());
    await expect.poll(() => shownTabs()[0]).toMatch(/^Terminal/);
    await terminal(secondNav());
    await expect.poll(() => shownTabs()[1]).toMatch(/^Terminal/);
    expect(shownTabs()[0]).toMatch(/^Terminal/);
    await expect
      .poll(() => [panelOf("alpha")?.maximized, panelOf("beta")?.maximized])
      .toEqual([true, true]);
    stored = localStorage.getItem("classic:workspace-tabs")!;
  }
  useWorkspaceTabsStore.setState({ tabs: [], recentIds: [], panelViews: [], layout: 0 });
  const { byThreadKey: panels } = useRightPanelStore.getState();
  localStorage.setItem("classic:workspace-tabs", stored);
  await useWorkspaceTabsStore.persist.rehydrate();
  const { tabs, recentIds, panelViews, layout, usedPane } = useWorkspaceTabsStore.getState();
  // The second side was in use.
  await using app = await openApp({
    path: `/${ENVIRONMENT_ID}/beta`,
    saved: { tabs, recentIds, panelViews, layout, usedPane, main: null },
    panels,
  });
  await expect
    .poll(shownTabs)
    .toEqual([expect.stringMatching(/^Terminal/), expect.stringMatching(/^Terminal/)]);
  expect([tabNames()[0], secondTabs()[0]]).toEqual(["Thread alpha", "Thread beta"]);
  expect(useWorkspaceTabsStore.getState().usedPane).toBe(1);
  await userEvent.click(tab("Thread alpha"));
  await expect.poll(() => path(app)).toBe("alpha");
  await expect.poll(() => shownTabs()[0]).toBe("Thread alpha");
  expect(shownTabs()[1]).toMatch(/^Terminal/);
});

/** Drags a tab over a point of the workspace, as shares of its size, and lets go there. */
async function dragTabTo(name: string, x: number, y: number) {
  const from = tab(name).element().getBoundingClientRect();
  const fire = (target: Element, type: string, clientX: number, clientY: number) =>
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: true, isPrimary: true, buttons: 1, clientX, clientY }),
    );
  fire(tab(name).element(), "pointerdown", from.x + 5, from.y + 5);
  fire(document.body, "pointermove", from.x + 20, from.y + 5);
  await expect.poll(() => document.querySelector("[data-pane-drop]")).not.toBeNull();
  const area = document.querySelector("[data-pane-drop]")!;
  const { left, top, width, height } = area.getBoundingClientRect();
  fire(area, "pointermove", left + width * x, top + height * y);
  const edge = () => area.getAttribute("data-edge");
  await expect.poll(edge).toBe(x > y ? "right" : "down");
  fire(area, "pointerup", left + width * x, top + height * y);
  await expect.poll(() => document.querySelector("[data-pane-drop]")).toBeNull();
}
/** Where the second pane is, next to the first. */
const splitSide = () => {
  const second = document.querySelector<HTMLElement>(SECOND);
  return second === null ? undefined : second.offsetLeft > 0 ? "right" : "down";
};

it("splits with a tab dropped on an edge, also the tab on screen", async () => {
  await using _app = await openApp();
  await clickRow("beta");
  await clickRow("gamma");
  await dragTabTo("Thread alpha", 0.9, 0.5);
  await expect.poll(secondTitle).toBe("Thread alpha");
  expect(splitSide()).toBe("right");
  expect(activeTab()).toBe("Thread gamma");
  expect([tabNames(), secondTabs()]).toEqual([["Thread beta", "Thread gamma"], ["Thread alpha"]]);

  // The chat on screen moves over, and the one used before takes its place.
  await userEvent.click(secondNav().getByRole("button", { name: "Close split" }));
  await expect.poll(splitSide).toBeUndefined();
  await userEvent.click(tab("Thread alpha"));
  await dragTabTo("Thread alpha", 0.5, 0.9);
  await expect.poll(secondTitle).toBe("Thread alpha");
  await expect.poll(activeTab).toBe("Thread gamma");
  expect(splitSide()).toBe("down");
});

/** Drags a tab over another pane, and lets go `x` and `y` of the way across an element there. */
async function dragOver(from: Element, to: () => Element, x = 0.5, y = 0.5) {
  const start = from.getBoundingClientRect();
  const fire = (target: Element, type: string, clientX: number, clientY: number) =>
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: true, isPrimary: true, buttons: 1, clientX, clientY }),
    );
  fire(from, "pointerdown", start.x + 5, start.y + 5);
  fire(document.body, "pointermove", start.x + 20, start.y + 5);
  const cover = () => document.querySelector("[data-pane-drop]");
  await expect.poll(cover).not.toBeNull();
  const { left, top, width, height } = to().getBoundingClientRect();
  const point = [left + width * x, top + height * y] as const;
  const area = document.elementFromPoint(...point)?.closest("[data-pane-drop]");
  expect(area).toBeTruthy();
  fire(area!, "pointermove", ...point);
  await expect.poll(() => area!.querySelector("span, [data-tab-drop-spot]")).not.toBeNull();
  fire(area!, "pointerup", ...point);
  await expect.poll(cover).toBeNull();
}

/** Each pane's tabs by its place, in percent of the workspace. */
const grid = () => {
  const panes = [...document.querySelectorAll<HTMLElement>("[data-workspace-pane]")];
  const { offsetWidth, offsetHeight } = panes[0]!.parentElement!;
  const percent = (part: number, whole: number) => Math.round((part / whole) * 100);
  return Object.fromEntries(
    panes.map((pane) => [
      tabNamesOf(pane.querySelector("[data-workspace-tabs]")).join("+").replaceAll("Thread ", ""),
      [
        percent(pane.offsetLeft, offsetWidth),
        percent(pane.offsetTop, offsetHeight),
        percent(pane.offsetWidth, offsetWidth),
        percent(pane.offsetHeight, offsetHeight),
      ],
    ]),
  );
};
const paneWith = (id: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-workspace-pane]")].find((pane) =>
    pane.querySelector(`[data-workspace-tab$="${id}"]`),
  )!;
const editorOf = (id: string) => paneWith(id).querySelector("[data-testid='composer-editor']");
const tabOf = (id: string) => document.querySelector(`[data-workspace-tab$="${id}"]`)!;

it("splits any pane again, into a row or a grid, without restarting the chats", async () => {
  await using app = await openApp({
    width: 1800,
    threads: ["alpha", "beta", "gamma", "delta"].map((name) => threadWithHistory(name, 1)),
  });
  const first = mainComposer();
  await rowMenu("beta", "Split right");
  await expect.poll(grid).toEqual({ alpha: [0, 0, 50, 100], beta: [50, 0, 50, 100] });
  const second = editorOf("beta");
  await rowMenu("gamma", "Split right");
  await expect
    .poll(grid)
    .toEqual({ alpha: [0, 0, 33, 100], beta: [33, 0, 33, 100], gamma: [67, 0, 33, 100] });
  await expect.poll(() => path(app)).toBe("gamma");

  // From the row to one chat beside two.
  await dragOver(tabOf("gamma"), () => paneWith("beta"), 0.5, 0.9);
  await expect
    .poll(grid)
    .toEqual({ alpha: [0, 0, 50, 100], beta: [50, 0, 50, 50], gamma: [50, 50, 50, 50] });
  await userEvent.click(editorOf("alpha")!);
  await expect.poll(() => path(app)).toBe("alpha");
  await rowMenu("delta", "Split down");
  await expect.poll(grid).toEqual({
    alpha: [0, 0, 50, 50],
    delta: [0, 50, 50, 50],
    beta: [50, 0, 50, 50],
    gamma: [50, 50, 50, 50],
  });
  // Each chat's buttons are in its own corner.
  for (const id of ["alpha", "beta", "gamma", "delta"]) {
    const pane = paneWith(id).getBoundingClientRect();
    const controls = paneWith(id)
      .querySelector("[data-workspace-titlebar-controls]")!
      .getBoundingClientRect();
    expect(controls.left).toBeGreaterThan(pane.left);
    expect(controls.right).toBeLessThanOrEqual(pane.right);
    expect(controls.top).toBeGreaterThanOrEqual(pane.top);
    expect(controls.bottom).toBeLessThan(pane.top + 100);
  }

  // With four, a chat can still trade places, and a closed one's tabs go to its neighbour.
  await dragOver(tabOf("delta"), () => paneWith("gamma"), 0.05, 0.5);
  await expect.poll(grid).toEqual({
    alpha: [0, 0, 50, 100],
    beta: [50, 0, 50, 50],
    delta: [50, 50, 25, 50],
    gamma: [75, 50, 25, 50],
  });
  await userEvent.click(paneWith("gamma").querySelector('[aria-label="Close split"]')!);
  await expect
    .poll(grid)
    .toEqual({ alpha: [0, 0, 50, 100], beta: [50, 0, 50, 50], "delta+gamma": [50, 50, 50, 50] });
  await expect.poll(() => path(app)).toBe("delta");
  expect(editorOf("alpha")).toBe(first);
  expect(editorOf("beta")).toBe(second);
});

it("fills the workspace with one chat and brings the others back as they were", async () => {
  await using app = await openApp({ width: 1800 });
  await rowMenu("beta", "Split right");
  await rowMenu("gamma", "Split down");
  const before = {
    alpha: [0, 0, 50, 100],
    beta: [50, 0, 50, 50],
    gamma: [50, 50, 50, 50],
  };
  await expect.poll(grid).toEqual(before);
  await userEvent.click(editorOf("beta")!);
  await userEvent.keyboard("half a prompt");
  const editors = ["alpha", "beta", "gamma"].map(editorOf);
  const visible = () =>
    ["alpha", "beta", "gamma"].filter(
      (id) => getComputedStyle(editorOf(id)!).visibility === "visible",
    );
  await userEvent.click(paneWith("gamma").querySelector('[aria-label="Focus this chat"]')!);
  await expect.poll(visible).toEqual(["gamma"]);
  await expect.poll(() => grid().gamma).toEqual([0, 0, 100, 100]);
  await expect.poll(() => path(app)).toBe("gamma");

  // A chat of another pane takes its place.
  await clickRow("beta");
  await expect.poll(visible).toEqual(["beta"]);
  expect(editorOf("beta")!.textContent).toBe("half a prompt");
  await userEvent.click(page.getByRole("button", { name: "Show all 3 chats" }));
  await expect.poll(grid).toEqual(before);
  expect(visible()).toEqual(["alpha", "beta", "gamma"]);
  expect(["alpha", "beta", "gamma"].map(editorOf)).toEqual(editors);

  if (!isMacPlatform(navigator.platform)) return;
  await userEvent.keyboard("{Control>}0{/Control}");
  await expect.poll(visible).toEqual(["beta"]);
  await userEvent.keyboard("{Control>}0{/Control}");
  await expect.poll(visible).toEqual(["alpha", "beta", "gamma"]);
});

it("lets a side panel take the chat's place in a narrow split", async () => {
  await using _app = await openApp({ width: 1800 });
  await rowMenu("beta", "Split right");
  await rowMenu("gamma", "Split right");
  await expect.poll(() => Object.keys(grid())).toHaveLength(3);
  const beta = page.elementLocator(paneWith("beta"));
  const toggle = beta.getByRole("button", { name: "Toggle right panel" });
  const chatShown = () =>
    paneWith("beta").querySelector<HTMLElement>("[data-chat-column]")!.offsetWidth > 0;
  await userEvent.click(toggle);
  await expect.poll(chatShown).toBe(false);
  expect(beta.getByRole("button", { name: "Maximize panel" }).query()).toBeNull();
  // With room for both, they are beside each other.
  await userEvent.click(beta.getByRole("button", { name: "Focus this chat" }));
  await expect.poll(chatShown).toBe(true);
  await userEvent.click(page.getByRole("button", { name: "Show all 3 chats" }));
  await expect.poll(chatShown).toBe(false);
  await userEvent.click(toggle);
  await expect.poll(chatShown).toBe(true);
});

it("resizes two neighbours by the line between them", async () => {
  await using _app = await openApp({ width: 1800 });
  await rowMenu("beta", "Split right");
  await rowMenu("gamma", "Split right");
  await expect.poll(() => Object.keys(grid())).toHaveLength(3);
  const line = document.querySelector<HTMLElement>('[data-pane-divider="0"]')!;
  line.focus();
  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  await expect
    .poll(grid)
    .toEqual({ alpha: [0, 0, 40, 100], beta: [40, 0, 27, 100], gamma: [67, 0, 33, 100] });
  await userEvent.dblClick(line);
  await expect.poll(() => grid().alpha).toEqual([0, 0, 33, 100]);
  await userEvent.dragAndDrop(line, paneWith("beta"), { targetPosition: { x: 200, y: 300 } });
  await expect.poll(() => grid().alpha![2]).toBeGreaterThan(42);
  expect(grid().gamma).toEqual([67, 0, 33, 100]);
});

it("moves a tab to the other side by dragging or from its menu", async () => {
  await using app = await openApp();
  await clickRow("gamma");
  await rowMenu("beta", "Split right");
  await expect.poll(secondTitle).toBe("Thread beta");

  await dragOver(tab("Thread alpha").element(), () => secondTab("Thread beta").element(), 0.1);
  await expect.poll(secondTabs).toEqual(["Thread alpha", "Thread beta"]);
  expect([tabNames(), secondTitle()]).toEqual([["Thread gamma"], "Thread alpha"]);
  await expect.poll(() => path(app)).toBe("alpha");
  await expect.element(secondChat().getByTestId("composer-editor")).toHaveFocus();

  // Dropped on the chat itself, it goes last. The chat left behind stays on its side.
  await dragOver(secondTab("Thread alpha").element(), () =>
    document.querySelector("[data-chat-column]")!,
  );
  await expect.poll(tabNames).toEqual(["Thread gamma", "Thread alpha"]);
  expect([activeTab(), secondTitle()]).toEqual(["Thread alpha", "Thread beta"]);
  await expect.element(page.getByTestId("composer-editor").first()).toHaveFocus();

  // A terminal takes its chat along, and the last tab takes the side with it.
  const terminal = await newTerminal();
  await userEvent.click(tab(terminal), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Move to the other side" }));
  await expect.poll(secondTabs).toEqual(["Thread beta", "Thread alpha", terminal]);
  await expect.element(secondTab(terminal)).toHaveAttribute("aria-current", "page");
  expect(activeTab()).toBe("Thread gamma");
  await userEvent.click(tab("Thread gamma"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Move to the other side" }));
  await expect.poll(splitSide).toBeUndefined();
  expect(tabNames()).toEqual(["Thread beta", "Thread alpha", terminal, "Thread gamma"]);
  expect([activeTab(), path(app)]).toEqual(["Thread gamma", "gamma"]);
});

it("moves a project's empty new chat to the side that asks for one", async () => {
  await using _app = await openApp();
  const newChat = async (bar: ReturnType<typeof nav>) => {
    await userEvent.click(bar.getByRole("button", { name: "New tab" }));
    await userEvent.click(page.getByRole("menuitem", { name: "New chat" }));
  };
  await rowMenu("beta", "Split right");
  await expect.poll(secondTitle).toBe("Thread beta");
  await newChat(nav());
  await expect.poll(tabNames).toEqual(["Thread alpha", "New thread"]);
  await newChat(secondNav());
  await expect.poll(secondTabs).toEqual(["Thread beta", "New thread"]);
  expect([tabNames(), activeTab()]).toEqual([["Thread alpha"], "Thread alpha"]);
  await expect.element(secondChat().getByTestId("composer-editor")).toHaveFocus();
});

it("takes a chat dragged from the sidebar as a tab where it is dropped", async () => {
  await using app = await openApp();
  await clickRow("beta");
  const row = document.querySelector<HTMLElement>('[data-thread-item$="gamma"]')!;
  const from = row.getBoundingClientRect();
  const fire = (type: string, clientX: number, clientY: number, buttons = 1) =>
    (type === "pointerdown" ? row.querySelector("a, button, div")! : document).dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        isPrimary: true,
        buttons,
        clientX,
        clientY,
      }),
    );
  const drag = async (over: string, share: number, tabOf = tab) => {
    const to = tabOf(over).element().closest("[data-workspace-tab]")!.getBoundingClientRect();
    const point = [to.left + to.width * share, to.top + 10] as const;
    fire("pointerdown", from.x + 20, from.y + 10);
    fire("pointermove", from.x + 40, from.y + 10);
    await expect
      .poll(() => {
        fire("pointermove", ...point);
        return document.querySelector("[data-tab-drop-spot]");
      })
      .not.toBeNull();
    fire("pointerup", ...point, 0);
    await expect.poll(() => document.querySelector("[data-tab-drop-spot]")).toBeNull();
  };
  await drag("Thread beta", 0.2);
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread gamma", "Thread beta"]);
  // The chat on screen stays.
  expect(activeTab()).toBe("Thread beta");
  expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/beta`);
  // One that is open already moves.
  await drag("Thread beta", 0.8);
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread beta", "Thread gamma"]);

  // Each side of a split takes its own.
  await rowMenu("alpha", "Split right");
  await expect.poll(secondTitle).toBe("Thread alpha");
  await drag("Thread alpha", 0.2, secondTab);
  await expect.poll(secondTabs).toEqual(["Thread gamma", "Thread alpha"]);
  expect([tabNames(), secondTitle()]).toEqual([["Thread beta"], "Thread alpha"]);
});

it("closes the chat last used with the keyboard and brings it back", async () => {
  await using _app = await openApp();
  await clickRow("beta");
  await clickRow("gamma");
  await userEvent.click(tab("Thread beta"));
  await expect.poll(activeTab).toBe("Thread beta");
  await userEvent.keyboard("{ControlOrMeta>}w{/ControlOrMeta}");
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread gamma"]);
  await expect.poll(activeTab).toBe("Thread gamma");
  await userEvent.keyboard("{ControlOrMeta>}{Shift>}t{/Shift}{/ControlOrMeta}");
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread beta", "Thread gamma"]);
  await expect.poll(activeTab).toBe("Thread beta");

  // An open side panel closes first.
  await userEvent.keyboard("{ControlOrMeta>}d{/ControlOrMeta}");
  await expect.poll(() => document.querySelector("[data-right-panel-tabbar]")).not.toBeNull();
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("{ControlOrMeta>}w{/ControlOrMeta}");
  await expect.poll(() => document.querySelector("[data-right-panel-tabbar]")).toBeNull();
  expect(tabNames()).toHaveLength(3);

  // In a split, the second chat's tab closes while it has the keys.
  await rowMenu("gamma", "Split right");
  await expect.poll(secondTitle).toBe("Thread gamma");
  await userEvent.click(secondChat().getByTestId("composer-editor"));
  await userEvent.keyboard("{ControlOrMeta>}w{/ControlOrMeta}");
  await expect.poll(secondTitle).toBeNull();
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread beta"]);
  await expect.poll(activeTab).toBe("Thread beta");
});

it("opens the new tab menu with the keyboard, also with a side panel open and from a terminal", async () => {
  await using _app = await openApp();
  const composer = page.getByTestId("composer-editor");
  const menuItem = page.getByRole("menuitem", { name: "New terminal" });
  await userEvent.click(composer);
  await userEvent.keyboard("{ControlOrMeta>}d{/ControlOrMeta}");
  await expect.poll(() => document.querySelector("[data-right-panel-tabbar]")).not.toBeNull();
  await userEvent.click(composer);
  await userEvent.keyboard("{ControlOrMeta>}t{/ControlOrMeta}");
  await expect.element(page.getByRole("menuitem", { name: "New chat" })).toHaveFocus();
  // Dismissed, it leaves the keys where they were.
  await userEvent.keyboard("{Escape}");
  await expect.element(menuItem).not.toBeInTheDocument();
  await expect.element(composer).toHaveFocus();

  await userEvent.keyboard("{ControlOrMeta>}t{/ControlOrMeta}");
  await userEvent.click(menuItem);
  await expect.poll(activeTab).toMatch(/^Terminal/);
  await expect.poll(() => document.activeElement?.closest("[data-terminal-owner]")).toBeTruthy();
  // Elsewhere the key is Control+T, which belongs to the shell.
  if (!isMacPlatform(navigator.platform)) return;
  await userEvent.keyboard("{ControlOrMeta>}t{/ControlOrMeta}");
  await expect.element(menuItem).toBeVisible();
  await userEvent.keyboard("{Escape}");

  // In a split it is the menu of the side in use.
  await rowMenu("beta", "Split right");
  await expect.element(secondChat().getByTestId("composer-editor")).toHaveFocus();
  await userEvent.keyboard("{ControlOrMeta>}t{/ControlOrMeta}");
  const plus = (bar: ReturnType<typeof nav>) => bar.getByRole("button", { name: "New tab" });
  await expect.element(plus(secondNav())).toHaveAttribute("aria-expanded", "true");
  await expect.element(plus(nav())).toHaveAttribute("aria-expanded", "false");
});

it("goes to a tab by its number, also from a terminal, and on the side in use", async () => {
  await using _app = await openApp();
  await clickRow("beta");
  await clickRow("gamma");
  const hints = () => [...nav().element().querySelectorAll("kbd")].map((hint) => hint.textContent);
  await userEvent.keyboard("{Control>}");
  await expect.poll(hints).toEqual(["⌃1", "⌃2", "⌃3"]);
  await userEvent.keyboard("2");
  await expect.poll(activeTab).toBe("Thread beta");
  await userEvent.keyboard("{/Control}");
  await expect.poll(hints).toEqual([]);

  await newTerminal();
  await expect.poll(() => document.activeElement?.closest("[data-terminal-owner]")).toBeTruthy();
  await userEvent.keyboard("{Control>}1{/Control}");
  await expect.poll(activeTab).toBe("Thread alpha");
  await userEvent.keyboard("{Control>}4{/Control}");
  await expect.poll(activeTab).toBe("Terminal 1");
  await userEvent.keyboard("{Control>}1{/Control}");
  await expect.poll(activeTab).toBe("Thread alpha");

  // Each side counts its own tabs.
  await rowMenu("gamma", "Split right");
  await userEvent.click(tab("Thread beta"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Move to the other side" }));
  // A thread takes its terminal along.
  await expect.poll(secondTabs).toEqual(["Thread gamma", "Thread beta", "Terminal 1"]);
  await userEvent.click(secondChat().getByTestId("composer-editor"));
  await userEvent.keyboard("{Control>}1{/Control}");
  await expect.poll(secondTitle).toBe("Thread gamma");
  expect(activeTab()).toBe("Thread alpha");
  await userEvent.keyboard("hello");
  await expect.element(secondChat().getByTestId("composer-editor")).toHaveTextContent("hello");
});

it("pins a tab first and keeps it when the others close", async () => {
  await using _app = await openApp();
  await clickRow("beta");
  await clickRow("gamma");
  await userEvent.click(tab("Thread beta"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Pin tab" }));
  await expect.poll(tabNames).toEqual(["Thread beta", "Thread alpha", "Thread gamma"]);
  await expect
    .element(nav().getByRole("button", { name: "Close Thread beta" }))
    .not.toBeInTheDocument();
  await userEvent.click(tab("Thread gamma"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Close other chats" }));
  await expect.poll(tabNames).toEqual(["Thread beta", "Thread gamma"]);
  await userEvent.click(tab("Thread beta"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Unpin tab" }));
  await expect
    .element(nav().getByRole("button", { name: "Close Thread beta" }))
    .toBeInTheDocument();
});

it("closes a chat's tab when its thread settles, not when a settled one is opened", async () => {
  await using app = await openApp();
  await clickRow("beta");
  await clickRow("gamma");
  await clickRow("alpha");
  await expect.poll(activeTab).toBe("Thread alpha");
  await act(() => publishSettled("beta"));
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread gamma"]);
  expect(activeTab()).toBe("Thread alpha");

  // Reopened on purpose, it stays, also after leaving it.
  await userEvent.keyboard("{ControlOrMeta>}{Shift>}t{/Shift}{/ControlOrMeta}");
  await expect.poll(activeTab).toBe("Thread beta");
  await userEvent.click(tab("Thread alpha"));
  await expect.poll(activeTab).toBe("Thread alpha");
  expect(tabNames()).toEqual(["Thread alpha", "Thread beta", "Thread gamma"]);

  // The chat on screen closes once the sidebar has gone to its next thread.
  await userEvent.hover(row("alpha"));
  await userEvent.click(row("alpha").getByRole("button", { name: "Settle thread", exact: true }));
  await expect.poll(() => dispatchedCommands().map(({ type }) => type)).toContain("thread.settle");
  await act(() => publishSettled("alpha"));
  await expect.poll(tabNames).toEqual(["Thread beta", "Thread gamma"]);
  await expect.poll(activeTab).toBe("Thread gamma");
  expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/gamma`);

  // A pinned tab stays.
  await userEvent.click(tab("Thread beta"));
  await userEvent.click(tab("Thread gamma"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Pin tab" }));
  await act(() => publishSettled("gamma"));
  await userEvent.click(tab("Thread beta"));
  await expect.poll(activeTab).toBe("Thread beta");
  expect(tabNames()).toEqual(["Thread gamma", "Thread beta"]);
});

it("ends the split when the second chat's thread settles", async () => {
  await using _app = await openApp();
  await clickRow("beta");
  await rowMenu("alpha", "Split right");
  await expect.poll(secondTitle).toBe("Thread alpha");
  await userEvent.click(tab("Thread beta"));
  await act(() => publishSettled("alpha"));
  await expect.poll(secondTitle).toBeNull();
  expect(tabNames()).toEqual(["Thread beta"]);
  expect(activeTab()).toBe("Thread beta");
});

it("moves the second chat below while the side panel is open", async () => {
  await using _app = await openApp();
  await rowMenu("beta", "Split right");
  await expect.poll(splitSide).toBe("right");
  const buttons = page.getByRole("button", { name: "Toggle right panel" });
  // Either chat's panel needs the width.
  for (const togglePanel of [buttons.first(), buttons.last()]) {
    await userEvent.click(togglePanel);
    await expect.poll(splitSide).toBe("down");
    await userEvent.click(togglePanel);
    await expect.poll(splitSide).toBe("right");
  }
});

const panelOf = (id: string) =>
  useRightPanelStore.getState().byThreadKey[`${ENVIRONMENT_ID}:${id}`] ?? null;
const answerOf = (id: string) => page.getByText(`Answer 0 for ${id}.`);

it("gives keys and pastes to the chat last used, and only to that one", async () => {
  await using _app = await openApp();
  await rowMenu("beta", "Split down");
  const second = secondChat().getByTestId("composer-editor");
  await expect.element(second).toHaveFocus();
  const typeAt = async (id: string, text: string) => {
    await userEvent.click(answerOf(id));
    await userEvent.keyboard(text);
    const clipboardData = new DataTransfer();
    (document.activeElement as HTMLElement).blur();
    clipboardData.setData("text/plain", ` pasted ${id}`);
    answerOf(id)
      .element()
      .dispatchEvent(
        new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
      );
  };
  await typeAt("alpha", "one");
  await typeAt("beta", "two");
  await expect.poll(() => second.element().textContent).toBe("two pasted beta");
  await expect.poll(() => mainComposer()?.textContent).toBe("one pasted alpha");

  // A panel key acts on that chat's panel, and its launcher's keys open one tab there.
  await userEvent.click(answerOf("beta"));
  await userEvent.click(page.getByRole("button", { name: "Toggle right panel" }).first());
  await userEvent.click(page.getByRole("button", { name: "Toggle right panel" }).last());
  await expect
    .poll(() => [panelOf("alpha")?.isOpen, panelOf("beta")?.isOpen])
    .toEqual([true, true]);
  await userEvent.keyboard("t");
  await expect
    .poll(() => panelOf("beta")?.surfaces.map((surface) => surface.kind))
    .toEqual(["terminal"]);
  expect(panelOf("alpha")?.surfaces).toEqual([]);
  expect(secondTitle()).toBe("Thread beta");
  // The new terminal takes the focus, and the composer does not take it back.
  await expect
    .poll(() => {
      const terminal = document.activeElement?.closest("[data-terminal-owner]");
      return terminal?.closest(SECOND) != null;
    })
    .toBe(true);
});

it("moves a file link from the second chat to its own panel", async () => {
  const beta = threadWithHistory("beta", 1);
  const items = beta.items!.map((item) =>
    item.type === "assistant_message"
      ? { ...item, text: "See [Sidebar.tsx](/repo/src/Sidebar.tsx)." }
      : item,
  );
  await using _app = await openApp({
    threads: [threadWithHistory("alpha", 1), { ...beta, items }],
  });
  await rowMenu("beta", "Split down");
  await userEvent.click(secondChat().getByRole("link", { name: /Sidebar.tsx/ }));
  await expect.element(page.getByRole("dialog")).toBeVisible();
  expect(panelOf("beta")?.isOpen ?? false).toBe(false);
  await userEvent.click(page.getByRole("button", { name: "Open in panel" }));
  await expect.poll(() => panelOf("beta")?.isOpen).toBe(true);
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(panelOf("alpha")?.isOpen ?? false).toBe(false);
  expect(secondTitle()).toBe("Thread beta");
});

it("opens a side chat from the second chat in its own panel", async () => {
  await using _app = await openApp();
  await rowMenu("beta", "Split down");
  const second = secondChat().getByTestId("composer-editor");
  await userEvent.click(second);
  await userEvent.keyboard("/btw");
  await expect.element(page.getByRole("option", { name: /btw/ })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await userEvent.click(secondChat().getByRole("button", { name: "Toggle right panel" }));
  await userEvent.click(secondChat().getByRole("button", { name: /Side chat/ }));
  await expect
    .poll(() => panelOf("beta")?.surfaces.map((surface) => surface.kind))
    .toEqual(["thread"]);
  expect(panelOf("alpha")?.isOpen ?? false).toBe(false);
  expect(secondTitle()).toBe("Thread beta");
});

it("sends from the second chat to its own thread", async () => {
  await using _app = await openApp();
  await rowMenu("beta", "Split down");
  const editor = secondChat().getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.keyboard("from the second chat{Enter}");
  await expect.element(secondChat().getByText("from the second chat").first()).toBeVisible();
  await expect.element(editor).toHaveTextContent("");
  expect(mainComposer()!.textContent).toBe("");
});

it("keeps unsent text with its own chat when its tab changes or moves over", async () => {
  await using _app = await openApp();
  const second = secondChat().getByTestId("composer-editor");
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("for alpha");
  await rowMenu("beta", "Split right");
  await userEvent.click(second);
  await userEvent.keyboard("for beta");
  await expect.element(second).toHaveTextContent("for beta");

  // Another chat in its place starts empty, and the text waits for its chat to come back.
  await userEvent.click(row("gamma"));
  await expect.poll(secondTitle).toBe("Thread gamma");
  await expect.element(second).toHaveTextContent("");
  await expect.element(second).toHaveFocus();
  await userEvent.keyboard("for gamma");
  await userEvent.click(secondTab("Thread beta"));
  await expect.poll(secondTitle).toBe("Thread beta");
  await expect.element(second).toHaveTextContent("for beta");
  await expect.poll(() => mainComposer()?.textContent).toBe("for alpha");

  await userEvent.click(secondNav().getByRole("button", { name: "Close split" }));
  await expect.poll(activeTab).toBe("Thread alpha");
  expect(mainComposer()?.textContent).toBe("for alpha");
  await userEvent.click(tab("Thread beta"));
  await expect.poll(() => mainComposer()?.textContent).toBe("for beta");
  await userEvent.click(mainComposer()!);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => mainComposer()?.textContent).toBe("");
  await userEvent.click(tab("Thread gamma"));
  await expect.poll(() => mainComposer()?.textContent).toBe("for gamma");
});

it("ends the split with the last tab of either side", async () => {
  await using app = await openApp();
  await rowMenu("beta", "Split right");
  await clickRow("gamma");
  await expect.poll(secondTitle).toBe("Thread gamma");
  const composer = mainComposer();
  await userEvent.click(secondNav().getByRole("button", { name: "Close Thread gamma" }));
  await expect.poll(secondTitle).toBe("Thread beta");
  await userEvent.click(secondNav().getByRole("button", { name: "Close Thread beta" }));
  await expect.poll(secondTitle).toBeNull();
  await expect.poll(activeTab).toBe("Thread alpha");
  expect(path(app)).toBe("alpha");
  expect(mainComposer()).toBe(composer);

  // Closing the first side leaves the second with the whole workspace.
  await rowMenu("beta", "Split right");
  await userEvent.click(nav().getByRole("button", { name: "Close Thread alpha" }));
  await expect.poll(activeTab).toBe("Thread beta");
  await expect.poll(tabNames).toEqual(["Thread beta"]);
  expect(secondTitle()).toBeNull();
  expect(path(app)).toBe("beta");
});

it("keeps the first chat as it is when the other one's split closes", async () => {
  await using app = await openApp();
  await rowMenu("beta", "Split right");
  await expect.poll(secondTitle).toBe("Thread beta");
  const terminal = await newTerminal();
  await expect.poll(() => path(app)).toBe("alpha");
  await userEvent.click(secondNav().getByRole("button", { name: "Move below" }));
  await expect.poll(splitSide).toBe("down");
  expect(path(app)).toBe("alpha");
  await userEvent.click(secondNav().getByRole("button", { name: "Close split" }));
  await expect.poll(splitSide).toBeUndefined();
  expect([activeTab(), path(app)]).toEqual([terminal, "alpha"]);
  // The store names the same tab, so closing another one leaves it on screen.
  await userEvent.click(nav().getByRole("button", { name: "Close Thread beta" }));
  await expect.poll(tabNames).toEqual(["Thread alpha", terminal]);
  expect([activeTab(), path(app)]).toEqual([terminal, "alpha"]);
});

it.each(["in use", "not in use"])("drops a deleted chat's tabs on the side %s", async (use) => {
  await using app = await openApp();
  await rowMenu("beta", "Split right");
  await clickRow("gamma");
  await expect.poll(secondTitle).toBe("Thread gamma");
  await userEvent.click(secondNav().getByRole("button", { name: "New tab" }));
  await userEvent.click(page.getByRole("menuitem", { name: "New terminal" }));
  await expect.poll(secondTabs).toEqual(["Thread beta", "Thread gamma", "Terminal 1"]);
  await userEvent.click(secondTab("Thread gamma"));
  await expect.poll(secondTitle).toBe("Thread gamma");
  if (use === "not in use") await userEvent.click(tab("Thread alpha"));
  await expect.poll(() => path(app)).toBe(use === "in use" ? "gamma" : "alpha");
  await act(() => publishDeleted("gamma"));
  await expect.poll(secondTabs).toEqual(["Thread beta"]);
  await expect.poll(secondTitle).toBe("Thread beta");
  await expect.poll(() => path(app)).toBe(use === "in use" ? "beta" : "alpha");
});

it("opens an existing chat from the sidebar menu and from the search", async () => {
  await using app = await openApp();
  await rowMenu("beta", "New tab");
  await expect.poll(tabNames).toEqual(["Thread alpha", "Thread beta"]);
  expect(activeTab()).toBe("Thread alpha");

  await userEvent.click(nav().getByRole("button", { name: "New tab" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Open chat…" }));
  await userEvent.keyboard("gam");
  await userEvent.click(page.getByRole("option", { name: /Thread gamma/ }));
  await expect.poll(activeTab).toBe("Thread gamma");
  expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/gamma`);

  // Splitting the only chat asks for the other one.
  await userEvent.click(tab("Thread gamma"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Close other chats" }));
  await expect.poll(tabNames).toEqual(["Thread gamma"]);
  await userEvent.click(tab("Thread gamma"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Split right" }));
  await expect.element(page.getByRole("option", { name: /Thread gamma/ })).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("option", { name: /Thread alpha/ }));
  await expect.poll(secondTitle).toBe("Thread alpha");
});

it("has no tabs on a phone-sized window", async () => {
  await using _app = await openApp({ width: 390 });
  expect(document.querySelector("[data-workspace-tabs]")).toBeNull();
});

it("shows the limits under the thread list instead of a warning", async () => {
  await using _app = await openApp();
  await expect
    .element(page.getByRole("link", { name: /^Codex Weekly: 0% left\. Resets in / }))
    .toBeVisible();
  expect(document.querySelector("[data-sidebar-notices]")).toBeNull();
});

it("shows the most left of a provider's accounts, and lists every account when pointed at", async () => {
  await using _app = await openApp({
    providers: [
      codexAccount(CODEX_PROVIDER.instanceId, "Personal", [40, 26]),
      codexAccount("codex_work", "Work", [0, 13], null),
      // A fresh session does not help an account whose week is used up.
      codexAccount("codex_spent", "Spent", [0, 100]),
    ],
  });
  // The chat's own limits say whose they are, too.
  await expect
    .element(page.getByRole("button", { name: "Personal", expanded: true }))
    .toBeVisible();
  const row = page.getByRole("link", { name: /^Codex Work Weekly: 87% left/ });
  await expect.element(row).toHaveTextContent("Codex87%");
  await userEvent.hover(row);
  await expect
    .poll(() => document.querySelector('[data-slot="tooltip-popup"]')?.textContent)
    .toMatch(
      /^CodexLeftResets inPersonalSession · 5h60%.+Weekly74%.+SpentSession · 5h0%.+Weekly0%.+WorkSession · 5h100%–Weekly87%–$/,
    );
});
