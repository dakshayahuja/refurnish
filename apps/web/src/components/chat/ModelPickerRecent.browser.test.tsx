import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { ProviderModelPicker } from "./ProviderModelPicker";

const codex = ProviderInstanceId.make("codex");
const claude = ProviderInstanceId.make("claudeAgent");
const entries = deriveProviderInstanceEntries(
  [codex, claude].map((instanceId) => ({
    instanceId,
    driver: ProviderDriverKind.make(instanceId),
    enabled: true,
    installed: true,
    version: null,
    status: "ready" as const,
    auth: { status: "authenticated" as const },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
  })),
);
const options = new Map([
  [
    codex,
    [
      { slug: "one", name: "Codex one" },
      { slug: "two", name: "Codex two" },
    ],
  ],
  [claude, [{ slug: "three", name: "Claude three" }]],
]);

it("lists the model in use and then earlier picks from every provider", async () => {
  localStorage.clear();
  using _storage = { [Symbol.dispose]: () => localStorage.clear() };
  await using _screen = await render(
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={codex}
      model="one"
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={options}
      settingLabel="Choose model"
      onInstanceModelChange={() => {}}
    />,
  );
  const open = async (tab: string) => {
    await page.getByRole("button", { name: /^Choose model/ }).click();
    await page.getByRole("button", { name: tab, exact: true }).click();
  };
  const listed = () =>
    page
      .getByRole("option")
      .elements()
      .map((option) => /(Codex|Claude) (one|two|three)/.exec(option.textContent)?.[0]);

  await open("Recent");
  await expect.poll(listed).toEqual(["Codex one"]);
  await userEvent.keyboard("{Escape}");

  await open("Codex");
  await page.getByRole("option", { name: /Codex two/ }).click();
  await open("Claude");
  await page.getByRole("option", { name: /Claude three/ }).click();

  await open("Recent");
  await expect.poll(listed).toEqual(["Codex one", "Claude three", "Codex two"]);
});
