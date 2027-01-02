import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "./useLocalStorage";

export const FOLDED_MACHINES_STORAGE_KEY = "t3code:folded-project-machines:v1";

const NONE_FOLDED: ReadonlyArray<EnvironmentId> = [];
const FoldedMachines = Schema.Array(EnvironmentId);

/** Machines whose projects the "New thread in..." list hides under their heading. */
export function useFoldedMachines() {
  const [folded, setFolded] = useLocalStorage(
    FOLDED_MACHINES_STORAGE_KEY,
    NONE_FOLDED,
    FoldedMachines,
  );
  return {
    foldedMachines: new Set(folded),
    toggleMachine: (environmentId: EnvironmentId) =>
      setFolded((current) =>
        current.includes(environmentId)
          ? current.filter((id) => id !== environmentId)
          : [...current, environmentId],
      ),
  };
}
