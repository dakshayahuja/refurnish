import { useAtomValue } from "@effect/atom-react";
import { use, useEffect, useEffectEvent } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { resolveShortcutCommand, shortcutLabelForCommand } from "../keybindings";
import { isTerminalFocused } from "../lib/terminalFocus";
import { isMacPlatform } from "../lib/utils";
import { primaryServerKeybindingsAtom } from "../state/server";
import { BackgroundThreadContext } from "./chat/backgroundThread";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "./chat/composerFocusRedirect";

/**
 * Mod+T for the tab strip. It takes over the panel's "rightPanel.new", because the server owns the
 * list of commands a key can be bound to. Returns the key's label.
 */
export function useNewTabKey(onOpen: () => void) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = !use(BackgroundThreadContext);
  const open = useEffectEvent(() => {
    if (isCommandPaletteOpen() || document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR))
      return false;
    onOpen();
    return true;
  });
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      (event.target instanceof Element && event.target.closest("[data-keybinding-capture]"))
    )
      return;
    const command = resolveShortcutCommand(event, keybindings, {
      matchCommand: (candidate) => candidate === "rightPanel.new",
      readContext: () => ({
        rightPanelOpen: true,
        // Command+T means nothing to a shell. Control+T does.
        terminalFocus: !isMacPlatform(navigator.platform) && isTerminalFocused(),
      }),
    });
    if (command !== "rightPanel.new" || event.repeat || !open()) return;
    event.preventDefault();
    event.stopPropagation();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keys, before a focused terminal takes them, and to the same key forwarded from a focused browser page
  useEffect(() => {
    if (!enabled) return;
    window.addEventListener("keydown", onKeyDown, true);
    const unsubscribe = window.desktopBridge?.onMenuAction((action) => {
      if (action === "rightPanel.new") open();
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      unsubscribe?.();
    };
  }, [enabled]);
  return shortcutLabelForCommand(keybindings, "rightPanel.new", {
    context: { rightPanelOpen: true, terminalFocus: false },
  });
}
