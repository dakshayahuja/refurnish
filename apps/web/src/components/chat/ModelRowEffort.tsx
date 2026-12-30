import { useGT } from "gt-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { effortBarHeights } from "./EffortGlyph";
import type { ModelEffort } from "./modelEffort";

const MAX_BAR = 13;

/** A model row's effort levels as bars; a click picks the model at that level. */
export function ModelRowEffort(props: { effort: ModelEffort; onPick: (level: string) => void }) {
  const gt = useGT();
  const { levels, current } = props.effort;
  const [pointed, setPointed] = useState<string | null>(null);
  const shown = levels.findIndex((level) => level.id === (pointed ?? current));
  const heights = effortBarHeights(levels.length, MAX_BAR);
  return (
    <div
      role="group"
      aria-label={gt`Effort`}
      className="flex shrink-0 items-center gap-1"
      onPointerLeave={() => setPointed(null)}
    >
      <span
        className={cn(
          "text-xs whitespace-nowrap",
          pointed === null ? "text-muted-foreground" : "text-foreground",
        )}
      >
        {levels[shown]?.label}
      </span>
      <div className="flex">
        {levels.map((level, index) => (
          <button
            key={level.id}
            type="button"
            // The effort menu serves the keyboard; Tab leaves the list as before.
            tabIndex={-1}
            aria-label={gt`Use with ${{ level: level.label }} effort`}
            className="flex h-6 w-2 cursor-pointer items-end justify-center pb-1.5"
            onPointerEnter={() => setPointed(level.id)}
            onClick={(event) => {
              event.stopPropagation();
              props.onPick(level.id);
            }}
          >
            <span
              className={cn("w-1 rounded-xs bg-current", index > shown && "opacity-30")}
              style={{ height: heights[index] }}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
