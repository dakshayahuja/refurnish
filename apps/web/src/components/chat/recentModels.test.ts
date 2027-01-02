import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { recentModels } from "./recentModels";

const claude = ProviderInstanceId.make("claude");
const codex = ProviderInstanceId.make("codex");
const thread = (provider: ProviderInstanceId, model: string, at: string | null) => ({
  modelSelection: { instanceId: provider, model },
  latestUserAuthoredMessageAt: at,
});

describe("recentModels", () => {
  it("puts the model in use first, then the latest message or pick, once each", () => {
    const recent = recentModels(
      [
        thread(claude, "opus", "2026-12-01T00:00:00Z"),
        thread(codex, "sol", "2026-12-03T00:00:00Z"),
        thread(claude, "opus", "2026-12-04T00:00:00Z"),
        thread(codex, "astra", "2026-12-05T00:00:00Z"),
        thread(codex, "never-sent", null),
      ],
      [{ provider: claude, model: "haiku", at: "2026-12-06T00:00:00Z" }],
      { provider: codex, model: "sol" },
    );
    expect(recent.map(({ model }) => model)).toEqual(["sol", "haiku", "astra", "opus"]);
  });

  it("keeps the same model on two providers apart, and skips an unset one", () => {
    const recent = recentModels(
      [
        thread(claude, "opus", "2026-12-01T00:00:00Z"),
        thread(codex, "opus", "2026-12-02T00:00:00Z"),
      ],
      [],
      { provider: claude, model: "" },
    );
    expect(recent.map(({ provider }) => provider)).toEqual([codex, claude]);
  });
});
