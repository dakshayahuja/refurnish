import { createContext, use, useEffect, useEffectEvent, useState } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { isTerminalFocused } from "../lib/terminalFocus";
import { isMacPlatform } from "../lib/utils";
import { BackgroundThreadContext } from "./chat/backgroundThread";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "./chat/composerFocusRedirect";

const HINT_DELAY_MS = 200;
const NONE: readonly string[] = [];

/** The tabs that show their number, in order. Empty unless Control is held. */
export const TabNumbersContext = createContext(NONE);

/** The rendered tabs: the store also lists those the tag filter hides. */
const numberedTabs = (strip: HTMLElement) =>
  [...strip.querySelectorAll<HTMLElement>("[data-workspace-tab]")]
    .slice(0, 9)
    .map((tab) => tab.dataset.workspaceTab!);

/**
 * Control+1 to 9 for the tabs, as Command+1 to 9 is for the sidebar. Fixed, because the server
 * owns the list of commands a key can be bound to. Only on a Mac: elsewhere Control+1 is the
 * sidebar's. Control+0 is `onZoom`, while there is a split.
 */
export function useTabJumpKeys(
  strip: HTMLElement | null,
  onJump: (tabId: string) => void,
  onZoom: (() => void) | undefined,
) {
  const [numbered, setNumbered] = useState(NONE);
  const isMac = isMacPlatform(navigator.platform);
  const enabled = !use(BackgroundThreadContext) && isMac;
  const press = useEffectEvent((digit: string) => {
    if (digit === "0") return onZoom;
    const tabId = strip === null ? undefined : numberedTabs(strip)[Number(digit) - 1];
    return tabId === undefined ? undefined : () => onJump(tabId);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keys, before a focused terminal takes them
  useEffect(() => {
    if (strip === null || !enabled) return;
    let timer: number | undefined;
    const hide = () => {
      window.clearTimeout(timer);
      setNumbered(NONE);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const digit = /^Digit([0-9])$/.exec(event.code)?.[1];
      if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return hide();
      if (event.key === "Control") {
        // Holding Control is routine in a shell.
        if (event.repeat || isTerminalFocused()) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setNumbered(numberedTabs(strip)), HINT_DELAY_MS);
        return;
      }
      if (digit === undefined) return hide();
      window.clearTimeout(timer);
      if (
        event.defaultPrevented ||
        isCommandPaletteOpen() ||
        document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null ||
        (event.target instanceof Element && event.target.closest("[data-keybinding-capture]"))
      )
        return;
      const run = press(digit);
      if (run === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) run();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Control") hide();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", hide);
    };
  }, [enabled, strip]);
  return { numbered, zoomKey: isMac ? "⌃0" : null };
}
