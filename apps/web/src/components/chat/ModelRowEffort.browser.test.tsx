import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { modelEffort } from "./modelEffort";
import { ProviderModelPicker } from "./ProviderModelPicker";

const claude = ProviderInstanceId.make("claudeAgent");
const levels = [
  { id: "low", label: "Low" },
  { id: "high", label: "High", isDefault: true },
  { id: "max", label: "Max" },
];
const capabilities = {
  optionDescriptors: [
    { id: "effort", label: "Reasoning", type: "select" as const, options: levels },
  ],
};
const entries = deriveProviderInstanceEntries([
  {
    instanceId: claude,
    driver: ProviderDriverKind.make("claudeAgent"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
  },
]);
const options = new Map([
  [
    claude,
    [
      { slug: "opus", name: "Opus" },
      { slug: "sonnet", name: "Sonnet" },
    ],
  ],
]);

it("picks a model with the effort clicked on its row, and without one from its name", async () => {
  localStorage.clear();
  using _storage = { [Symbol.dispose]: () => localStorage.clear() };
  const onPick = vi.fn();
  await using _screen = await render(
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={claude}
      model="opus"
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={options}
      settingLabel="Choose model"
      onInstanceModelChange={onPick}
      readEffort={(instanceId, model) => modelEffort(capabilities, { instanceId, model })}
    />,
  );
  const trigger = page.getByRole("button", { name: /^Choose model/ });
  const sonnet = page.getByRole("option", { name: /Sonnet/ });
  const max = page.getByRole("button", { name: "Use with Max effort" });

  await trigger.click();
  await expect.element(sonnet).toBeInTheDocument();
  await expect.element(max).not.toBeInTheDocument();
  await userEvent.hover(sonnet);
  await expect.element(sonnet.getByText("High")).toBeInTheDocument();
  await expect
    .element(sonnet.getByRole("button", { name: "Add to favorites" }))
    .toBeInTheDocument();
  await userEvent.hover(max);
  await expect.element(sonnet.getByText("Max")).toBeInTheDocument();
  await userEvent.click(max);
  expect(onPick.mock.calls).toEqual([[claude, "sonnet", { id: "effort", value: "max" }]]);
  await expect.element(sonnet).not.toBeInTheDocument();

  await trigger.click();
  await userEvent.click(sonnet);
  expect(onPick.mock.calls.slice(1)).toEqual([[claude, "sonnet", undefined]]);
});
