import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  NodeId,
  ProviderSessionId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { startWorkspaceFocus } from "~/lib/workspaceFocus";
import { rightPanelHalves } from "~/rightPanelSplit";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import { enterPanelTab, useWorkspaceTabsStore } from "~/workspaceTabsStore";
import {
  answerRpc,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  threadWithHistory,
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

const MAIN = ThreadId.make("main");
const ref = scopeThreadRef(ENVIRONMENT_ID, MAIN);
const store = () => useRightPanelStore.getState();
const panel = () => selectThreadRightPanelState(store().byThreadKey, ref);
const sideChat = (name: string, more: Partial<FakeThread> = {}): FakeThread => ({
  ...threadWithHistory(name, 1),
  sideChatOf: MAIN,
  ...more,
});

async function openSideChats(chats = ["a", "b", "c"].map((name) => sideChat(name)), height = 900) {
  useWorkspaceTabsStore.setState(useWorkspaceTabsStore.getInitialState());
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  useComposerDraftStore.setState(useComposerDraftStore.getInitialState());
  await page.viewport(1400, height);
  const environment = installFakeEnvironment(
    [threadWithHistory("main", 1), threadWithHistory("other", 1), ...chats],
    {
      acceptCommands: true,
    },
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${MAIN}`] }));
  await router.load();
  const stopFocus = startWorkspaceFocus(router);
  const app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText("Answer 0 for main.")).toBeVisible();
  for (const { id } of chats) await act(() => store().openThread(ref, id));
  await expect.element(pane(chats.at(-1)!.id)).toBeVisible();
  return {
    router,
    [Symbol.asyncDispose]: async () => {
      await app[Symbol.asyncDispose]();
      stopFocus();
      environment[Symbol.dispose]();
    },
  };
}

const pane = (id: string) =>
  page
    .elementLocator(document.body)
    .getByTestId("side-thread-pane")
    .filter({
      has: page.getByText(`Answer 0 for ${id}.`),
    });
const composer = (id: string) => pane(id).getByTestId("composer-editor");
const textOf = (id: string) => composer(id).element().textContent;
const panes = () =>
  [...document.querySelectorAll<HTMLElement>("[data-side-chat-pane]")].map(
    (element) => element.dataset.sideChatPane,
  );
const tabElement = (id: string) =>
  document.querySelector<HTMLElement>(`[data-panel-tab="thread:${id}"]`)!;
const names = (strip: string) =>
  [...document.querySelectorAll<HTMLElement>(`${strip} [data-panel-tab]`)].map((tab) =>
    tab.dataset.panelTab!.replace("thread:", ""),
  );
/** The tabs of the upper and of the lower strip, as drawn. */
const strips = () => [names("[data-right-panel-tabbar]"), names("[data-right-panel-bottom-tabs]")];

async function menu(id: string, item: string) {
  await userEvent.click(page.elementLocator(tabElement(id)), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: item }));
}

/** The names drawn loose on the page, as the one under the pointer is. */
const ghosts = () =>
  [...document.querySelectorAll("body > [aria-hidden]")]
    .map((element) => element.textContent)
    .filter((text) => text?.startsWith("Thread "));

/** Drags a tab to a point of an element, `x` and `y` of the way across it. */
async function drag(id: string, to: () => Element, x: number, y: number) {
  const from = tabElement(id);
  const start = from.getBoundingClientRect();
  const fire = (target: Element, type: string, clientX: number, clientY: number) =>
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: true, isPrimary: true, buttons: 1, clientX, clientY }),
    );
  fire(from, "pointerdown", start.x + 5, start.y + 5);
  // A drag starts on the second move in a row.
  fire(document.body, "pointermove", start.x + 20, start.y + 5);
  fire(document.body, "pointermove", start.x + 21, start.y + 5);
  const cover = () => document.querySelector("[data-split-drop], [data-side-drop]");
  await expect.poll(cover).not.toBeNull();
  const area = cover()!;
  const { left, top, width, height } = to().getBoundingClientRect();
  const point = [left + width * x, top + height * y] as const;
  expect(document.elementFromPoint(...point)?.closest("[data-split-drop], [data-side-drop]")).toBe(
    area,
  );
  fire(area, "pointermove", ...point);
  await expect.poll(() => area.querySelector("span, [data-tab-drop-spot]")).not.toBeNull();
  await expect.poll(ghosts).toEqual([`Thread ${id}`]);
  fire(area, "pointerup", ...point);
  await expect.poll(cover).toBeNull();
  await expect.poll(ghosts).toEqual([]);
}

it("moves side chats between the halves by dragging and from the menu", async () => {
  await using _app = await openSideChats();
  expect(strips()).toEqual([["a", "b", "c"], []]);
  await drag("c", () => document.querySelector("[data-right-panel-surface-content]")!, 0.5, 0.9);
  await expect.poll(strips).toEqual([["a", "b"], ["c"]]);
  expect(panes()).toEqual(["b", "c"]);
  await expect.element(composer("c")).toHaveFocus();

  // Before the tab it is let go on, or last over the chat itself.
  await drag("a", () => tabElement("c"), 0.1, 0.5);
  await expect.poll(strips).toEqual([["b"], ["a", "c"]]);
  expect(panes()).toEqual(["b", "a"]);
  await drag("c", () => document.querySelector("[data-right-panel-surface-content]")!, 0.5, 0.5);
  await expect.poll(strips).toEqual([["b", "c"], ["a"]]);
  // dnd-kit swallows clicks for 50 ms after a drop.
  await expect
    .poll(async () => {
      await userEvent.click(page.elementLocator(tabElement("b")).getByText("Thread b"));
      return panes();
    })
    .toEqual(["b", "a"]);
  await expect.element(composer("b")).toHaveFocus();

  await menu("c", "Move to bottom");
  await expect.poll(strips).toEqual([["b"], ["a", "c"]]);
  // Only within its own half.
  await menu("a", "Close others");
  await expect.poll(strips).toEqual([["b"], ["a"]]);
  await menu("a", "Move to top");
  await expect.poll(strips).toEqual([["b", "a"], []]);
  expect(panes()).toEqual(["a"]);

  await menu("b", "Move to bottom");
  await userEvent.click(pane("b").getByRole("button", { name: "Close side chat" }));
  await expect.poll(strips).toEqual([["a"], []]);
  // The only tab has nothing to split from.
  await userEvent.click(page.elementLocator(tabElement("a")), { button: "right" });
  await expect.element(page.getByRole("menuitem", { name: "Close", exact: true })).toBeVisible();
  await expect
    .element(page.getByRole("menuitem", { name: "Move to bottom" }))
    .not.toBeInTheDocument();
});

it("gives up a drag when its chat leaves the screen", async () => {
  await using app = await openSideChats();
  const from = tabElement("c");
  const { x, y } = from.getBoundingClientRect();
  const fire = (target: Element, type: string, clientX: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        isPrimary: true,
        buttons: 1,
        clientX,
        clientY: y + 5,
      }),
    );
  fire(from, "pointerdown", x + 5);
  fire(document.body, "pointermove", x + 20);
  fire(document.body, "pointermove", x + 21);
  const cover = () => document.querySelector("[data-split-drop]");
  await expect.poll(cover).not.toBeNull();
  const other = ThreadId.make("other");
  await act(() => store().openTerminal(scopeThreadRef(ENVIRONMENT_ID, other), "term-1"));
  await app.router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: ENVIRONMENT_ID, threadId: other },
  });
  await expect.element(page.getByText("Answer 0 for other.")).toBeVisible();
  fire(document.body, "pointerup", x + 20);
  await expect.poll(cover).toBeNull();
});

it("gives keys and pastes to the side chat in use, and only to that one", async () => {
  await using _app = await openSideChats();
  await menu("c", "Move to bottom");
  await expect.element(composer("c")).toHaveFocus();
  await userEvent.keyboard("below");
  await userEvent.click(composer("b"));
  await userEvent.keyboard("above");
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", " pasted");
  composer("b")
    .element()
    .dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  await expect.poll(() => [textOf("b"), textOf("c")]).toEqual(["above pasted", "below"]);

  await userEvent.click(composer("c"));
  await userEvent.keyboard("{ControlOrMeta>}s{/ControlOrMeta}");
  await expect.poll(() => [textOf("b"), textOf("c")]).toEqual(["above pasted", ""]);
  await userEvent.click(composer("b"));
  await userEvent.keyboard("{Enter}");
  await expect.element(pane("b").getByText("above pasted").first()).toBeVisible();
  expect(
    dispatchedCommands().flatMap((command) =>
      command.type === "message.dispatch" ? [command.threadId] : [],
    ),
  ).toEqual(["b"]);

  await userEvent.click(composer("c"));
  await userEvent.keyboard("{ControlOrMeta>}w{/ControlOrMeta}");
  await expect.poll(strips).toEqual([["a", "b"], []]);
  expect(panes()).toEqual(["b"]);
});

it("stops and answers only the side chat whose button is pressed", async () => {
  const busy = (name: string) => {
    const chat = sideChat(name);
    return {
      ...chat,
      runs: chat.runs.map((run) => ({ ...run, status: "running" as const, completedAt: null })),
    };
  };
  const asking: FakeThread = {
    ...busy("b"),
    runtimeRequests: [
      {
        id: RuntimeRequestId.make("request-b"),
        nodeId: NodeId.make("node-b"),
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "command",
        status: "pending",
        responseCapability: { type: "live", providerSessionId: ProviderSessionId.make("session") },
        createdAt: threadWithHistory("b", 1).runs[0]!.requestedAt,
        resolvedAt: null,
      },
    ],
  };
  // Stop first reads which run to end.
  using _projection = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ threadId }: { readonly threadId: ThreadId }) => {
      const { runs } = threadId === "a" ? busy("a") : asking;
      return Effect.succeed({
        thread: { pullRequests: [] },
        runs,
        providerThreads: [],
        turnItems: [],
      });
    },
  );
  await using _app = await openSideChats([busy("a"), asking]);
  await menu("b", "Move to bottom");
  await expect.poll(panes).toEqual(["a", "b"]);
  await userEvent.click(pane("a").getByRole("button", { name: "Stop generation" }));
  const sent = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "thread.stop" || command.type === "runtime-request.respond"
        ? [[command.type, command.threadId]]
        : [],
    );
  await expect.poll(sent).toEqual([["thread.stop", "a"]]);
  await userEvent.click(pane("b").getByRole("button", { name: "Approve", exact: true }));
  await expect.poll(sent).toEqual([
    ["thread.stop", "a"],
    ["runtime-request.respond", "b"],
  ]);
});

it("shows one half at a time in a low window and keeps what was typed", async () => {
  await using _app = await openSideChats();
  await menu("c", "Move to bottom");
  await expect.element(composer("c")).toHaveFocus();
  await userEvent.keyboard("unsent");
  await page.viewport(1400, 500);
  await expect.poll(strips).toEqual([["a", "b", "c"], []]);
  expect(panes()).toEqual(["c"]);
  await expect.element(composer("c")).toHaveFocus();
  await userEvent.click(page.elementLocator(tabElement("b")).getByText("Thread b"));
  await expect.poll(panes).toEqual(["b"]);
  await expect.element(composer("b")).toHaveFocus();
  await userEvent.click(page.elementLocator(tabElement("c")).getByText("Thread c"));
  await expect.poll(panes).toEqual(["c"]);
  await expect.element(composer("c")).toHaveFocus();
  await expect.poll(() => textOf("c")).toBe("unsent");
  await page.viewport(1400, 900);
  await expect.poll(strips).toEqual([["a", "b"], ["c"]]);
  expect([textOf("b"), textOf("c")]).toEqual(["", "unsent"]);
});

it("resizes the halves, and gives a side chat opened as a tab the whole window", async () => {
  await using _app = await openSideChats();
  await menu("c", "Move to bottom");
  const handle = page.getByRole("separator", { name: "Resize the side chats" });
  const height = () => document.querySelector("[data-right-panel-bottom]")!.clientHeight;
  const before = height();
  await userEvent.click(handle);
  await userEvent.keyboard("{ArrowUp}");
  await expect.poll(height).toBeGreaterThan(before);
  expect(panel().bottom?.size).toBe(55);

  await act(() => enterPanelTab(ref, "thread:c"));
  await expect.poll(() => rightPanelHalves(panel()).bottom).toBeNull();
  await expect.element(pane("c")).toBeVisible();
  expect(panes()).toEqual(["c"]);

  // One below that is opened while another tab has the window comes into sight.
  await act(() => store().moveToHalf(ref, ["thread:b"], "bottom"));
  await act(() => enterPanelTab(ref, "thread:c"));
  await expect.element(pane("b")).not.toBeVisible();
  await act(() => store().openThread(ref, ThreadId.make("b")));
  await expect.element(pane("b")).toBeVisible();
});

it("opens a narrow chat's details while the other side of a split shows its own", async () => {
  await using _app = await openSideChats();
  // The side panel leaves the first chat too little room for a card, so its details pop up.
  await page.viewport(2500, 1080);
  await act(() =>
    useWorkspaceTabsStore
      .getState()
      .openSplit({ threadKey: `${ENVIRONMENT_ID}:other`, title: "other" }, "right"),
  );
  const shown = () =>
    [...document.querySelectorAll<HTMLElement>("[data-thread-details-panel]")]
      .map((details) => details.dataset.threadDetailsPanel)
      .toSorted();
  await expect.poll(shown).toEqual(["inline"]);
  const toggle = page.getByRole("button", { name: "Toggle thread details panel" }).first();
  await userEvent.click(toggle);
  await expect.poll(shown).toEqual(["inline", "popover"]);
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(toggle);
  await expect.poll(shown).toEqual(["inline"]);
});
