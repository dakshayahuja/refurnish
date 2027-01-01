import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ChildThreadApproval } from "@t3tools/client-runtime/state/thread-requests";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useGT } from "gt-react";
import { useState } from "react";
import { ChevronDownIcon, ChevronUpIcon, ShieldIcon } from "~/classicIcons";
import { useEnvironmentScope } from "../../state/session";
import { childThreadApprovalsAtom, threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { PendingApprovalCard } from "./TimelinePendingApprovalRow";
import "./ComposerActivityPill.css";

/** A side chat's or subagent's approval, drawn like the chat's own in the composer pill. */
function ChildApproval({ entry }: { entry: ChildThreadApproval }) {
  const canRespond = useEnvironmentScope(entry.thread.environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToApproval, { reportFailure: false });
  const gt = useGT();
  const [open, setOpen] = useState(true);
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { approval } = entry;
  const label = gt`Approval from ${{ title: entry.title }}`;
  return (
    <section
      aria-label={label}
      data-activity="frame"
      data-expanded={open}
      className="shrink-0"
      style={{ width: open ? "min(460px,100%)" : "max-content" }}
    >
      {open ? (
        <div data-activity="question">
          <PendingApprovalCard
            approval={approval}
            inPill
            activeThreadEnvironmentId={entry.thread.environmentId}
            canOperateThread={canRespond}
            respondingRequestIds={responding ? [approval.requestId] : []}
            onRespondToApproval={async (requestId, decision) => {
              if (!canRespond || responding) return;
              setResponding(true);
              setError(null);
              const result = await respond({
                environmentId: entry.thread.environmentId,
                input: { threadId: entry.thread.threadId, requestId, decision },
              });
              if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
                const failure = squashAtomCommandFailure(result);
                setError(
                  failure instanceof Error
                    ? failure.message
                    : gt`Failed to submit approval decision.`,
                );
              }
              setResponding(false);
              return result;
            }}
          />
          {error !== null ? (
            <p role="alert" className="px-3 py-1 text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
      <div data-activity="summary">
        <button
          type="button"
          data-activity="main"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <ShieldIcon className="text-warning" />
          <span className="truncate">{label}</span>
          {open ? (
            <ChevronDownIcon aria-hidden className="text-muted-foreground" />
          ) : (
            <ChevronUpIcon aria-hidden className="text-muted-foreground" />
          )}
        </button>
      </div>
    </section>
  );
}

export function ChildThreadApprovals({
  threadRef,
  onOpenThread,
}: {
  threadRef: ScopedThreadRef | null;
  onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
}) {
  const approvals = useAtomValue(childThreadApprovalsAtom(threadRef));
  if (approvals.length === 0) return null;
  return (
    // The padding keeps the scroll box from cutting the cards' shadows; the margins take it back.
    <div className="pointer-events-none -mx-5 -mt-1.5 -mb-3 flex max-h-86 flex-col items-center gap-2 overflow-auto px-5 pt-1.5 pb-5">
      {approvals.map((entry) => (
        <ChildApproval
          key={JSON.stringify([
            entry.thread.environmentId,
            entry.thread.threadId,
            entry.approval.requestId,
          ])}
          entry={entry}
          onOpenThread={onOpenThread}
        />
      ))}
    </div>
  );
}
