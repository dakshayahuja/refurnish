// Adapted from https://github.com/keshav-exe/t3code-custom-frontend (MIT, see THIRD-PARTY.md).
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { providerModelKey } from "@t3tools/client-runtime/model-ordering";
import { useState } from "react";

import { useQuietThreadShells } from "../../state/entities";

export const RECENT_MODEL_LIMIT = 8;
const PICKS_KEY = "refurnish.modelPicks";
const MAX_PICKS = 20;

export interface RecentModel {
  readonly provider: ProviderInstanceId;
  readonly model: string;
}
interface UsedModel extends RecentModel {
  readonly at: string;
}
type Thread = Pick<EnvironmentThreadShell, "modelSelection" | "latestUserAuthoredMessageAt">;

/** The model in use, then the rest by when you last messaged or picked them. */
export function recentModels(
  threads: readonly Thread[],
  picks: readonly UsedModel[],
  active: RecentModel,
): RecentModel[] {
  const used = [
    ...picks,
    ...threads.flatMap(({ modelSelection, latestUserAuthoredMessageAt: at }) =>
      at ? [{ provider: modelSelection.instanceId, model: modelSelection.model, at }] : [],
    ),
  ].toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const byKey = new Map<string, RecentModel>();
  for (const { provider, model } of [active, ...used]) {
    const key = providerModelKey(provider, model);
    if (model && !byKey.has(key)) byKey.set(key, { provider, model });
  }
  return [...byKey.values()];
}

function isPick(value: unknown): value is UsedModel {
  if (typeof value !== "object" || value === null) return false;
  const pick = value as Record<string, unknown>;
  return (
    typeof pick.provider === "string" &&
    typeof pick.model === "string" &&
    typeof pick.at === "string" &&
    !Number.isNaN(Date.parse(pick.at))
  );
}

function readPicks(): UsedModel[] {
  try {
    const picks: unknown = JSON.parse(localStorage.getItem(PICKS_KEY) ?? "[]");
    return Array.isArray(picks) ? picks.filter(isPick) : [];
  } catch {
    return [];
  }
}

/** Threads only show the model of their last message, so a pick counts from the moment it is made. */
export function recordModelPick(provider: ProviderInstanceId, model: string): void {
  const others = readPicks().filter((pick) => pick.provider !== provider || pick.model !== model);
  const picks = [{ provider, model, at: new Date().toISOString() }, ...others];
  try {
    localStorage.setItem(PICKS_KEY, JSON.stringify(picks.slice(0, MAX_PICKS)));
  } catch {
    // Full or blocked storage only costs this pick its place in the list.
  }
}

/** Fixed while the picker is open, so rows do not move under the pointer. */
export function useRecentModels(active: RecentModel): readonly RecentModel[] {
  const threads = useQuietThreadShells();
  const [recent] = useState(() => recentModels(threads, readPicks(), active));
  return recent;
}
