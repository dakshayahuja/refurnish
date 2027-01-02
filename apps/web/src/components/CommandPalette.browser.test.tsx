import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { openCommandPalette } from "../commandPaletteBus";
import { useCommandPaletteStore } from "../commandPaletteStore";
import { LAST_USED_PROJECT_STORAGE_KEY } from "../hooks/useHandleNewThread";
import { FOLDED_MACHINES_STORAGE_KEY } from "../hooks/useFoldedMachines";
import { removeLocalStorageItem } from "../hooks/useLocalStorage";
import { PINNED_PROJECT_ORDER_STORAGE_KEY } from "../hooks/usePinnedProjectOrder";
import { makeThreadFixture } from "../test-fixtures";
import type { Project, Thread } from "../types";
import { CommandPalette } from "./CommandPaletteHost";
import { filterCommandPaletteGroups } from "./CommandPalette.logic";

const entities = vi.hoisted(() => ({
  projects: [] as ReadonlyArray<Project>,
  threads: [] as ReadonlyArray<Thread>,
  activeThread: undefined as Thread | undefined,
  machines: [] as ReadonlyArray<{ readonly id: string; readonly name: string }>,
  machinesChanged: () => undefined as void,
  handleNewThread: vi.fn(async () => undefined),
  togglePin: vi.fn((_group: { readonly displayName: string }) => undefined),
  preloadThreadPullRequestsPanel: vi.fn(),
  present: ({ id, name }: { readonly id: string; readonly name: string }) => ({
    environmentId: id,
    label: name,
    connection: { phase: "connected" },
    entry: {
      profile: { _tag: "None" },
      target: {
        _tag: id === "local" ? "PrimaryConnectionTarget" : "BearerConnectionTarget",
        connectionId: id,
        label: name,
      },
    },
    serverConfig: {
      environment: { platform: { os: "linux", machine: "laptop" }, capabilities: {} },
      settings: DEFAULT_SERVER_SETTINGS,
      providers: [],
      homeDirectory: "/work",
    },
  }),
}));
vi.mock("./CommandPalette.logic", { spy: true });
vi.mock("./chat/rightPanelSurfacePreload", async (original) => ({
  ...(await original<typeof import("./chat/rightPanelSurfacePreload")>()),
  preloadThreadPullRequestsPanel: entities.preloadThreadPullRequestsPanel,
}));
vi.mock("../state/server", async (original) => {
  const actual = await original<typeof import("../state/server")>();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const { THREAD_JUMP_KEYBINDING_COMMANDS } = await import("@t3tools/contracts/keybindings");
  // The default jump bindings are desktop-only; these hold in the browser too.
  const jumpBindings = compileResolvedKeybindingsConfig(
    THREAD_JUMP_KEYBINDING_COMMANDS.map((command, index) => ({
      key: `mod+${index + 1}`,
      command,
    })),
  );
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(jumpBindings) };
});
vi.mock("../hooks/useHandleNewThread", async (original) => {
  const actual = await original<typeof import("../hooks/useHandleNewThread")>();
  return {
    ...actual,
    useHandleNewThread: () => ({
      ...actual.useHandleNewThread(),
      activeThread: entities.activeThread,
      handleNewThread: entities.handleNewThread,
    }),
  };
});
vi.mock("../hooks/useProjectGroupUpdate", async (original) => ({
  ...(await original<typeof import("../hooks/useProjectGroupUpdate")>()),
  useProjectPin: () => ({
    canPinProjectGroup: () => true,
    setProjectGroupPinned: () => undefined,
    toggleProjectGroupPin: entities.togglePin,
  }),
}));
vi.mock("../state/presentation", async (original) => {
  const actual = await original<typeof import("../state/presentation")>();
  const { Atom } = await import("effect/reactivity");
  const { presentationsAtom } = actual.environmentPresentations;
  return {
    ...actual,
    environmentPresentations: {
      ...actual.environmentPresentations,
      presentationsAtom: Atom.make((get) => {
        entities.machinesChanged = () => get.refreshSelf();
        return entities.machines.length === 0
          ? get(presentationsAtom)
          : new Map(entities.machines.map((machine) => [machine.id, entities.present(machine)]));
      }),
    },
  };
});
vi.mock("../state/environments", async (original) => {
  const actual = await original<typeof import("../state/environments")>();
  return {
    ...actual,
    useEnvironments: () =>
      entities.machines.length === 0
        ? actual.useEnvironments()
        : {
            ...actual.useEnvironments(),
            environments: entities.machines.map(entities.present),
          },
    usePrimaryEnvironmentId: () =>
      entities.machines.length === 0 ? actual.usePrimaryEnvironmentId() : "local",
  };
});
vi.mock("../state/entities", async (original) => ({
  ...(await original<typeof import("../state/entities")>()),
  useProjects: () => entities.projects,
  usePaletteThreadShells: () => entities.threads,
  readVisibleThreadShells: () => entities.threads,
  useServerConfigs: () =>
    new Map([[EnvironmentId.make("local"), { environment: { capabilities: {} }, settings: {} }]]),
}));

function setup(state: Partial<typeof entities> = {}) {
  // Earlier browser test files share this origin's localStorage; a remembered project
  // that is not listed here hides the default "New thread in <project>" row.
  removeLocalStorageItem(LAST_USED_PROJECT_STORAGE_KEY);
  useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
  entities.projects = state.projects ?? [];
  entities.threads = state.threads ?? [];
  entities.activeThread = state.activeThread;
  entities.machines = state.machines ?? [];
  entities.machinesChanged();
  entities.handleNewThread.mockClear();
  entities.togglePin.mockClear();
  entities.preloadThreadPullRequestsPanel.mockClear();
}

function setupThreadWithLinkedPullRequest() {
  const thread = makeThreadFixture({
    environmentId: EnvironmentId.make("local"),
    pullRequests: [
      {
        host: "github.com",
        repository: "acme/app",
        number: 1,
        url: "https://github.com/acme/app/pull/1",
        source: "manual",
        linkedAt: "2026-03-01T00:00:00.000Z",
        snapshot: null,
        stack: null,
      },
    ],
  });
  setup({ threads: [thread], activeThread: thread });
}

function makeProject(title: string, environmentId = "local"): Project {
  return {
    id: ProjectId.make(title),
    environmentId: EnvironmentId.make(environmentId),
    title,
    workspaceRoot: `/work/${title}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
    scripts: [],
  };
}

/** Newest first, so `alpha N` is the Nth search result. */
function makeSearchableThreads(count: number) {
  return Array.from({ length: count }, (_, index) =>
    makeThreadFixture({
      id: ThreadId.make(`alpha-${index}`),
      environmentId: EnvironmentId.make("local"),
      title: `alpha ${index}`,
      updatedAt: new Date(Date.UTC(2026, 2, 1, 0, count - index)).toISOString(),
    }),
  );
}

describe("CommandPalette open intents", () => {
  it("opens a searched project's latest listed thread, not a newer subagent, delegated task, or parked thread", async () => {
    const environmentId = EnvironmentId.make("local");
    const projectId = ProjectId.make("acme");
    const parentId = ThreadId.make("parent");
    const delegatedId = ThreadId.make("delegated");
    setup({
      projects: [
        {
          id: projectId,
          environmentId,
          title: "Acme",
          workspaceRoot: "/work/acme",
          repositoryIdentity: null,
          defaultModelSelection: null,
          createdAt: "2026-03-01T00:00:00.000Z",
          updatedAt: "2026-03-01T00:00:00.000Z",
          scripts: [],
        },
      ],
      threads: [
        makeThreadFixture({
          id: parentId,
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-02T00:00:00.000Z",
        }),
        makeThreadFixture({
          id: ThreadId.make("subagent"),
          environmentId,
          projectId,
          updatedAt: "2026-03-03T00:00:00.000Z",
          lineage: {
            rootThreadId: parentId,
            parentThreadId: parentId,
            relationshipToParent: "subagent",
          },
        }),
        makeThreadFixture({
          id: delegatedId,
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-04T00:00:00.000Z",
          delegatedFrom: {
            environmentId,
            threadId: parentId,
            title: "Parent",
          },
        }),
        makeThreadFixture({
          id: ThreadId.make("settled"),
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-05T00:00:00.000Z",
          settledOverride: "settled",
        }),
        makeThreadFixture({
          id: ThreadId.make("snoozed"),
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-06T00:00:00.000Z",
          snoozedUntil: "2999-01-01T00:00:00.000Z",
        }),
      ],
    });
    await using screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "Acme" });
    await page.getByRole("option", { name: /Acme/ }).first().click();

    await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/local/parent"));
  });

  it("numbers filtered New thread in... rows from 1 and jumps to them", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    setup({ projects: [makeProject("server"), makeProject("lima")] });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ open: "new-thread-in" });
    await userEvent.fill(page.getByPlaceholder("Search..."), "li");
    await expect.element(page.getByRole("option", { name: /server/ })).not.toBeInTheDocument();
    await expect.element(page.getByRole("option", { name: /lima/ })).toMatchTextContent("Ctrl1");
    await userEvent.keyboard("{Control>}1{/Control}");

    await vi.waitFor(() =>
      expect(entities.handleNewThread).toHaveBeenCalledWith({
        environmentId: EnvironmentId.make("local"),
        projectId: ProjectId.make("lima"),
      }),
    );
  });

  it("groups New thread in... projects by machine and numbers them as shown", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    setup({
      machines: [
        { id: "local", name: "Desk" },
        { id: "remote", name: "Attic" },
      ],
      projects: [
        makeProject("attic-web", "remote"),
        makeProject("lima"),
        makeProject("attic-api", "remote"),
        makeProject("server"),
      ],
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    const rows = () =>
      [
        ...document.querySelectorAll(
          "[data-command-palette] :is([data-slot=command-group-label], [role=option])",
        ),
      ].map((row) => row.textContent);

    openCommandPalette({ open: "new-thread-in" });
    await expect
      .poll(rows)
      .toEqual([
        "DeskLocal",
        "LAlima~/limaCtrl1",
        "SRserver~/serverCtrl2",
        "Attic",
        "AWattic-web~/attic-webCtrl3",
        "AAattic-api~/attic-apiCtrl4",
      ]);

    await userEvent.fill(page.getByPlaceholder("Search projects or machines..."), "attic");
    await expect
      .poll(rows)
      .toEqual(["Attic", "AWattic-web~/attic-webCtrl1", "AAattic-api~/attic-apiCtrl2"]);
    await userEvent.keyboard("{Control>}2{/Control}");

    await vi.waitFor(() =>
      expect(entities.handleNewThread).toHaveBeenCalledWith({
        environmentId: EnvironmentId.make("remote"),
        projectId: ProjectId.make("attic-api"),
      }),
    );
  });

  it("lists pinned projects above the machines and keeps the order they are dragged to", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    const pin = (project: Project, pinnedAt: string): Project => ({ ...project, pinnedAt });
    const web = makeProject("attic-web", "remote");
    const pinned = [
      pin(makeProject("lima"), "2026-03-03T00:00:00.000Z"),
      pin(makeProject("attic-api", "remote"), "2026-03-02T00:00:00.000Z"),
    ];
    setup({
      machines: [
        { id: "local", name: "Desk" },
        { id: "remote", name: "Attic" },
      ],
      projects: [...pinned, web],
    });
    removeLocalStorageItem(PINNED_PROJECT_ORDER_STORAGE_KEY);
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    const rows = () =>
      [
        ...document.querySelectorAll(
          "[data-command-palette] :is([data-slot=command-group-label], [role=option])",
        ),
      ].map((row) => row.textContent);

    openCommandPalette({ open: "new-thread-in" });
    await expect
      .poll(rows)
      .toEqual([
        "Pinned",
        "AAattic-apiAtticCtrl+1",
        "LAlimaDeskCtrl+2",
        "Attic",
        "AWattic-web~/attic-webCtrl3",
      ]);

    await userEvent.dragAndDrop(
      page.getByText("lima", { exact: true }),
      page.getByText("attic-api", { exact: true }),
      { steps: 8 },
    );
    await expect
      .poll(() => rows().slice(0, 3))
      .toEqual(["Pinned", "LAlimaDeskCtrl+1", "AAattic-apiAtticCtrl+2"]);
    expect(entities.handleNewThread).not.toHaveBeenCalled();

    entities.projects = [...pinned, pin(web, "2026-03-04T00:00:00.000Z")];
    const search = page.getByPlaceholder("Search projects or machines...");
    await userEvent.fill(search, "attic");
    await expect
      .poll(rows)
      .toEqual(["Attic", "AAattic-api~/attic-apiCtrl1", "AWattic-web~/attic-webCtrl2"]);
    await userEvent.fill(search, "");
    await expect
      .poll(rows)
      .toEqual(["Pinned", "LAlimaDeskCtrl+1", "AAattic-apiAtticCtrl+2", "AWattic-webAtticCtrl+3"]);
  });

  it("still takes clicks on other rows after an unpin from a pill", async () => {
    setup({
      machines: [
        { id: "local", name: "Desk" },
        { id: "remote", name: "Attic" },
      ],
      projects: [
        { ...makeProject("lima"), pinnedAt: "2026-03-02T00:00:00.000Z" },
        makeProject("attic-web", "remote"),
      ],
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    openCommandPalette({ open: "new-thread-in" });

    await userEvent.click(page.getByTitle("Unpin lima"));
    await userEvent.hover(page.getByText("attic-web", { exact: true }));
    await userEvent.click(page.getByTitle("Pin attic-web"));

    expect(entities.togglePin.mock.calls.map(([group]) => group.displayName)).toEqual([
      "lima",
      "attic-web",
    ]);
    expect(entities.handleNewThread).not.toHaveBeenCalled();
  });

  it("folds a machine's projects, skips them for shortcuts, and still finds them", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    setup({
      machines: [
        { id: "local", name: "Desk" },
        { id: "remote", name: "Attic" },
      ],
      projects: [makeProject("lima"), makeProject("attic-web", "remote")],
    });
    removeLocalStorageItem(FOLDED_MACHINES_STORAGE_KEY);
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    const rows = () =>
      [
        ...document.querySelectorAll(
          "[data-command-palette] :is([data-slot=command-group-label], [role=option])",
        ),
      ].map((row) => row.textContent);
    openCommandPalette({ open: "new-thread-in" });

    await userEvent.click(page.getByText("Desk", { exact: true }));
    await expect.poll(rows).toEqual(["DeskLocal1", "Attic", "AWattic-web~/attic-webCtrl1"]);

    const search = page.getByPlaceholder("Search projects or machines...");
    await userEvent.fill(search, "lima");
    await expect.poll(rows).toEqual(["DeskLocal", "LAlima~/limaCtrl1"]);
    await userEvent.fill(search, "");
    await expect.poll(rows).toEqual(["DeskLocal1", "Attic", "AWattic-web~/attic-webCtrl1"]);

    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(entities.handleNewThread).toHaveBeenCalledWith({
        environmentId: EnvironmentId.make("remote"),
        projectId: ProjectId.make("attic-web"),
      }),
    );
    removeLocalStorageItem(FOLDED_MACHINES_STORAGE_KEY);
  });

  it("lets Shift+Home and Shift+End select text in the search input", async () => {
    setup({ projects: [makeProject("server"), makeProject("lima")] });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "lima" });
    const input = page.getByRole("combobox");
    await expect.element(input).toHaveValue("lima");
    await expect.element(page.getByRole("option", { name: /lima/ }).first()).toBeVisible();
    const element = input.element() as HTMLInputElement;
    element.setSelectionRange(4, 4);

    await userEvent.keyboard("{Shift>}{Home}{/Shift}");
    expect([element.selectionStart, element.selectionEnd]).toEqual([0, 4]);

    element.setSelectionRange(0, 0);
    await userEvent.keyboard("{Shift>}{End}{/Shift}");
    expect([element.selectionStart, element.selectionEnd]).toEqual([0, 4]);
  });

  it("shows the environment label on scratch threads without a project", async () => {
    const environmentId = EnvironmentId.make("remote");
    setup({
      projects: [],
      threads: [
        makeThreadFixture({
          id: ThreadId.make("scratch-thread"),
          environmentId,
          projectId: ProjectId.make("missing-scratch-project"),
          title: "Scratchpad investigation",
          branch: null,
        }),
      ],
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "Scratchpad" });

    const option = page.getByRole("option", { name: /Scratchpad investigation/ });
    await expect.element(option).toBeVisible();
    await expect.element(option.getByText("Remote")).toBeVisible();
  });

  it("preloads the linked items panel when hover after typing highlights its row", async () => {
    setupThreadWithLinkedPullRequest();
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({});
    await userEvent.fill(page.getByRole("combobox"), "linked");
    const option = page.getByRole("option", { name: /Show linked items/ });
    await option.hover();

    await expect.element(option).toHaveAttribute("data-highlighted");
    expect(entities.preloadThreadPullRequestsPanel).toHaveBeenCalled();
  });

  it("highlights the first row after typing, and one ArrowDown reaches and preloads the second", async () => {
    setupThreadWithLinkedPullRequest();
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({});
    await userEvent.fill(page.getByRole("combobox"), "stack");
    const rows = page.getByRole("option");
    await expect.element(rows.nth(1)).toMatchTextContent("Show linked items");
    await expect.element(rows.first()).toHaveAttribute("data-active");
    expect(entities.preloadThreadPullRequestsPanel).not.toHaveBeenCalled();
    await userEvent.keyboard("{ArrowDown}");

    await expect.element(rows.nth(1)).toHaveAttribute("data-active");
    await expect.element(rows.first()).not.toHaveAttribute("data-active");
    expect(entities.preloadThreadPullRequestsPanel).toHaveBeenCalled();
  });

  it("moves the highlight without filtering again, and Enter opens the row it reached", async () => {
    setup({ threads: makeSearchableThreads(20) });
    await using screen = await render(<CommandPalette>{null}</CommandPalette>);

    // Typing would leave a debounced message search to land among the moves.
    openCommandPalette({ query: "alpha" });
    const rows = page.getByRole("option", { name: /alpha/ });
    // The first move also records that the user reached the results.
    await rows.nth(1).hover();
    await expect.element(rows.nth(1)).toHaveAttribute("data-active");

    const filterPasses = vi.mocked(filterCommandPaletteGroups);
    filterPasses.mockClear();
    await rows.nth(2).hover();
    await expect.element(rows.nth(2)).toHaveAttribute("data-active");
    await userEvent.keyboard("{ArrowDown>15/}");

    const active = page.getByRole("option", { name: /alpha 17/ });
    await expect.element(active).toHaveAttribute("data-active");
    await expect.element(active).toBeInViewport();
    expect(document.querySelectorAll('[role="option"][data-active]')).toHaveLength(1);
    expect(filterPasses.mock.calls.length, "redundant palette filter passes").toBe(0);

    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/local/alpha-17"));
  });

  it.each([
    { name: "opens the typed thread", text: "alpha 7", opens: "/local/alpha-7" },
    {
      name: "keeps a mouse choice that still matches",
      settled: "alpha",
      text: "alpha 1",
      hover: /alpha 12/,
      opens: "/local/alpha-12",
    },
  ])("Enter before the rows follow the text $name", async (row) => {
    const { settled = "", text, hover, opens } = row;
    setup({ projects: [makeProject("server")], threads: makeSearchableThreads(20) });
    await using screen = await render(<CommandPalette>{null}</CommandPalette>);
    openCommandPalette({ query: settled });
    const oldRow = page.getByRole("option", { name: hover ?? /New thread in server/ });
    await expect.element(oldRow).toBeVisible();
    const oldRowElement = oldRow.element();

    // One task: the browser gets no chance to render the deferred rows between the events.
    const input = page.getByRole("combobox").element() as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setValue.call(input, text);
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    if (hover) oldRowElement.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );

    await expect.element(oldRow).not.toBeInTheDocument();
    expect(entities.handleNewThread).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe(opens));
  });

  it.each([
    ["MacIntel", "Meta"],
    ["Linux x86_64", "Control"],
  ])(
    "%s copy prefers selected search text over the highlighted thread",
    async (platform, modifier) => {
      using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
      // Its linked PR must not replace the thread the user picked.
      setupThreadWithLinkedPullRequest();
      const others = makeSearchableThreads(2);
      const picked = { ...entities.threads[0]!, title: "alpha linked" };
      entities.threads = [...others, picked];
      entities.activeThread = others[0];
      using write = vi.spyOn(navigator.clipboard, "write").mockResolvedValue();
      await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

      openCommandPalette({ query: "alpha" });
      const linked = page.getByRole("option", { name: /alpha linked/ });
      await linked.hover();
      await expect.element(linked).toHaveAttribute("data-active");
      const input = page.getByRole("combobox").element() as HTMLInputElement;

      input.setSelectionRange(1, 1);
      await userEvent.keyboard("{Shift>}{ArrowRight>3/}{/Shift}");
      const copy = new KeyboardEvent("keydown", {
        key: "c",
        metaKey: modifier === "Meta",
        ctrlKey: modifier === "Control",
        bubbles: true,
        cancelable: true,
      });
      expect(input.dispatchEvent(copy)).toBe(true);
      expect(window.getSelection()?.toString()).toBe("lph");
      expect(write).not.toHaveBeenCalled();
      expect(useCommandPaletteStore.getState().open).toBe(true);

      await userEvent.keyboard("{ArrowRight}");
      await userEvent.keyboard(`{${modifier}>}c{/${modifier}}`);
      await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
      const copied = await write.mock.calls[0]![0][0]!.getType("text/plain");
      expect(await copied.text()).toContain(`/local/${picked.id}`);
      expect(useCommandPaletteStore.getState().open).toBe(false);
    },
  );
});
