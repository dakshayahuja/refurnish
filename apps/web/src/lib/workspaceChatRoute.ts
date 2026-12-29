import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { linkOptions } from "@tanstack/react-router";

import { useComposerDraftStore } from "../composerDraftStore";
import { readThreadShell } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { leavePanelTab, takeClosedChat } from "../workspaceTabsStore";

/** Where a chat shows in the main view, whether it is a thread or an unsent draft. */
export function workspaceChatRoute(threadKey: string) {
  const ref = parseScopedThreadKey(threadKey);
  if (ref === null) return null;
  const draftId =
    readThreadShell(ref) === null ? useComposerDraftStore.getState().getDraftIdByRef(ref) : null;
  return draftId === null
    ? linkOptions({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) })
    : linkOptions({ to: "/draft/$draftId", params: { draftId } });
}

/** Puts the last closed chat tab back and says where it shows. Null when a panel tab is next. */
export function reopenClosedChat() {
  const tab = takeClosedChat((closed) => {
    const ref = parseScopedThreadKey(closed.threadKey);
    // A discarded draft has nothing to come back to.
    return (
      ref !== null &&
      (!closed.draft ||
        readThreadShell(ref) !== null ||
        useComposerDraftStore.getState().getDraftIdByRef(ref) !== null)
    );
  });
  if (tab === null) return null;
  leavePanelTab(tab.threadKey);
  return workspaceChatRoute(tab.threadKey);
}
