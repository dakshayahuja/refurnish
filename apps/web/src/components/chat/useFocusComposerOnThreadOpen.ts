import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { use, useEffect, useEffectEvent } from "react";

import { restoreFocusOnThreadEnter } from "../../lib/terminalFocus";
import { canReturnFocusTo, requestWorkspaceFocus } from "../../lib/workspaceFocus";
import { BackgroundThreadContext } from "./backgroundThread";

/** Restores thread focus as soon as the composer mounts. */
export function useFocusComposerOnThreadOpen(
  threadRef: ScopedThreadRef | null,
  root: HTMLElement | null,
  enabled: boolean,
  terminalOpen: boolean,
  focusComposer: () => void,
) {
  const background = use(BackgroundThreadContext);
  // Coming into use later moves no focus: the click or key that did it has its own target.
  const isUnused = useEffectEvent(() => background);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores DOM focus on thread entry and after the drawer opens or closes
  useEffect(() => {
    if (!threadRef || !enabled || !root) return;
    return restoreFocusOnThreadEnter(threadRef, {
      root,
      unused: isUnused(),
      focusComposer: (sideChatId) => {
        // Keep focus on a sidebar rename input or the draft project picker trigger.
        const active = root.ownerDocument.activeElement;
        if (active?.matches("[data-sidebar-row] input, [data-draft-project-trigger]")) return;
        // Thread pop-outs leave conversation tabs in the main window.
        if (sideChatId && root.ownerDocument === document) {
          if (window.matchMedia("(pointer: coarse)").matches) return;
          const selector = `[data-side-chat-pane="${CSS.escape(sideChatId)}"] [data-workspace-area="composer"] [contenteditable="true"]`;
          const editor = document.querySelector<HTMLElement>(selector);
          if (editor && canReturnFocusTo(editor)) {
            editor.focus({ preventScroll: true });
            if (document.activeElement === editor) return;
          }
          requestWorkspaceFocus({ area: "panel", selector });
          return;
        }
        focusComposer();
      },
    });
  }, [
    threadRef,
    root,
    enabled,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Drawer visibility changes also restore focus after explicit open/close actions.
    terminalOpen,
    focusComposer,
  ]);
}
