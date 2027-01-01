import * as Schema from "effect/Schema";

import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import { useLocalStorage } from "./useLocalStorage";

export const PINNED_PROJECT_ORDER_STORAGE_KEY = "t3code:pinned-project-order:v1";

const NO_ORDER: ReadonlyArray<string> = [];
const PinnedProjectOrder = Schema.Array(Schema.String);

type PinnedGroup = Pick<SidebarProjectSnapshot, "projectKey" | "pinned"> & {
  readonly memberProjects: ReadonlyArray<{ readonly pinnedAt?: string | null | undefined }>;
};

/** Keys of the pinned projects as arranged by hand; the rest follow, newest pin last. */
export function orderPinnedProjectKeys(
  groups: ReadonlyArray<PinnedGroup>,
  saved: ReadonlyArray<string>,
): string[] {
  const rank = new Map(saved.map((key, index) => [key, index]));
  return groups
    .filter((group) => group.pinned)
    .map((group) => ({
      key: group.projectKey,
      rank: rank.get(group.projectKey) ?? saved.length,
      pinnedAt: group.memberProjects.flatMap(({ pinnedAt }) => pinnedAt ?? []).toSorted()[0] ?? "",
    }))
    .toSorted((a, b) => a.rank - b.rank || (a.pinnedAt < b.pinnedAt ? -1 : 1))
    .map(({ key }) => key);
}

/** Puts the listed projects in `keys` order; projects of an offline machine keep their places. */
export function savePinnedProjectOrder(
  saved: ReadonlyArray<string>,
  keys: ReadonlyArray<string>,
): string[] {
  const listed = new Set(keys);
  let index = 0;
  const next = saved.map((key) => (listed.has(key) ? keys[index++]! : key));
  return [...next, ...keys.slice(index)];
}

export function usePinnedProjectOrder(groups: ReadonlyArray<PinnedGroup>) {
  const [saved, setSaved] = useLocalStorage(
    PINNED_PROJECT_ORDER_STORAGE_KEY,
    NO_ORDER,
    PinnedProjectOrder,
  );
  return {
    pinnedProjectKeys: orderPinnedProjectKeys(groups, saved),
    arrangePinnedProjects: (keys: ReadonlyArray<string>) =>
      setSaved((current) => savePinnedProjectOrder(current, keys)),
  };
}
