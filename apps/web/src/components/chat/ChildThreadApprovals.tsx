import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ChildThreadApproval } from "@t3tools/client-runtime/state/thread-requests";
import {
  fullAccessOverrideExplanation,
  PUSH_HOOKS_APPROVAL_QUESTION,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { T, useGT, useMessages } from "gt-react";
import { useState, type ReactNode } from "react";
import { ArrowUpRightIcon, ChevronDownIcon, ChevronUpIcon, ShieldIcon } from "~/classicIcons";
import { useEnvironmentScope } from "../../state/session";
import { childThreadApprovalsAtom, threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { ApprovalText } from "./ApprovalText";
import { ComposerPendingApprovalActions } from "./ComposerPendingApprovalActions";
import { PushHooksApprovalDetails } from "./PushHooksApprovalDetails";
import { PendingApprovalCard } from "./TimelinePendingApprovalRow";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import "./ComposerActivityPill.css";

/** What a child asks to do and the answers to it, without saying which child. */
export function ChildApprovalBody({
  entry,
  staleNote,
}: {
  entry: Pick<ChildThreadApproval, "thread" | "approval">;
  /** What to do when the session that asked is gone. */
  staleNote?: ReactNode;
}) {
  const canRespond = useEnvironmentScope(entry.thread.environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToApproval, { reportFailure: false });
  const gt = useGT();
  const messages = useMessages();
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { approval } = entry;
  return (
    <>
      {approval.pushHooks ? (
        <>
          <p className="mb-1">{messages(PUSH_HOOKS_APPROVAL_QUESTION)}</p>
          <PushHooksApprovalDetails pushHooks={approval.pushHooks} />
        </>
      ) : (
        <ApprovalText text={approval.detail || approval.requestKind} />
      )}
      {approval.appName ? <p className="mt-2 text-muted-foreground">{approval.appName}</p> : null}
      {approval.responseCapability !== "live" ? (
        <p className="mt-2 text-warning">
          {staleNote ?? (
            <T>Provider process is gone. Interrupt or restart the child thread to respond.</T>
          )}
        </p>
      ) : null}
      {approval.reason ? <p className="mt-2 text-muted-foreground">{approval.reason}</p> : null}
      {approval.fullAccessOverride ? (
        <p className="mt-2 text-muted-foreground">
          {fullAccessOverrideExplanation(approval.fullAccessOverride, messages)}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <ComposerPendingApprovalActions
          environmentId={entry.thread.environmentId}
          requestId={approval.requestId}
          isResponding={responding}
          canRespond={approval.responseCapability === "live"}
          disabled={!canRespond}
          options={approval.options}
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
      </div>
      {error !== null ? (
        <p role="alert" className="mt-2 text-destructive">
          {error}
        </p>
      ) : null}
    </>
  );
}

/** A side chat's or subagent's approval, drawn like the chat's own in the composer pill. */
function ChildApproval({
  entry,
  onOpenThread,
}: {
  entry: ChildThreadApproval;
  onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
}) {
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
          // As wide as the button at the end, so the name stays in the middle.
          className={open ? "ps-13.25!" : undefined}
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
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                data-activity="main"
                className="flex-none!"
                aria-label={gt`Open ${{ title: entry.title }}`}
                onClick={() => onOpenThread(entry.thread.threadId, entry.thread.environmentId)}
              />
            }
          >
            <ArrowUpRightIcon aria-hidden className="text-muted-foreground" />
          </TooltipTrigger>
          <TooltipPopup>{gt`Open ${{ title: entry.title }}`}</TooltipPopup>
        </Tooltip>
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
    <div className="pointer-events-none -mx-5 -mt-1.5 -mb-3 scrollbar-gutter-both flex max-h-86 flex-col items-center gap-2 overflow-auto px-5 pt-1.5 pb-5">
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
