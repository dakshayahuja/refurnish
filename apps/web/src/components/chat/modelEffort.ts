import {
  getDescriptorStringValue,
  isReasoningSelect,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ModelCapabilities } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { getProviderOptionDescriptors } from "@t3tools/shared/model";

export interface ModelEffort {
  /** The option these levels set, such as "effort". */
  readonly optionId: string;
  /** Lowest first. */
  readonly levels: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  readonly current: string | null;
}

const OFF_LEVELS = new Set(["off", "none"]);
// These are not steps on the scale, so only the effort menu offers them.
const UNSCALED_LEVELS = new Set([...OFF_LEVELS, "default", "ultracode", "persistent"]);
const MAX_LEVELS = 7;

/** The model's effort as steps from low to high, or null when it has no such scale. */
export function modelEffort(
  capabilities: ModelCapabilities | null | undefined,
  selection: ModelSelection,
  reported?: ModelSelection | null,
): ModelEffort | null {
  if (!capabilities) return null;
  const descriptor = getProviderOptionDescriptors({
    caps: capabilities,
    selections: selection.options,
  }).find(isReasoningSelect);
  if (!descriptor) return null;
  const choices = selectableProviderOptionChoices(descriptor);
  // ACP agents may list levels high to low; an off level last marks that order.
  const ordered = OFF_LEVELS.has(choices.at(-1)?.id ?? "") ? choices.toReversed() : choices;
  const levels = ordered.filter((level) => !UNSCALED_LEVELS.has(level.id));
  if (levels.length < 2 || levels.length > MAX_LEVELS) return null;
  return {
    optionId: descriptor.id,
    levels,
    current: getDescriptorStringValue(descriptor, selection, reported),
  };
}
