import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { useGT } from "gt-react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  CompactContextButton,
  ContextMeter,
  ContextNumbers,
  contextReading,
} from "./ThreadDetailsUsage";

/** A side chat's context, in its composer because it has no thread details of its own. */
export function ComposerContextUsage({
  usage,
  onCompact,
  compactUnavailableReason,
}: {
  readonly usage: ContextWindowSnapshot | null;
  readonly onCompact: () => void;
  readonly compactUnavailableReason: string | null;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const name = gt({ context: "context window row label" })`Context`;
  if (!usage) {
    return (
      <Tooltip>
        <TooltipTrigger
          render={<span tabIndex={0} className="flex h-6 items-center gap-1.5 px-1.75" />}
        >
          {name}
          <span>{gt({ context: "context usage not reported" })`N/A`}</span>
        </TooltipTrigger>
        <TooltipPopup side="top">{gt`The provider has not reported context usage.`}</TooltipPopup>
      </Tooltip>
    );
  }
  const reading = contextReading(usage, locale, gt);
  return (
    <div className="flex min-w-0 items-center gap-0.5" data-composer-context-usage>
      <Tooltip>
        <TooltipTrigger
          aria-label={reading.name}
          render={
            <span
              role="group"
              tabIndex={0}
              className="flex h-6 min-w-0 items-center gap-2 ps-1.75"
            />
          }
        >
          <span className="hidden @md/composer-surface:inline">{name}</span>
          <span className={reading.used === null ? "flex" : "flex w-32"}>
            <ContextMeter reading={reading} />
          </span>
        </TooltipTrigger>
        <TooltipPopup side="top" describesTrigger={false}>
          <ContextNumbers usage={usage} label={reading.label} />
        </TooltipPopup>
      </Tooltip>
      <CompactContextButton
        variant="ghost"
        onCompact={onCompact}
        unavailableReason={compactUnavailableReason}
      />
    </div>
  );
}
