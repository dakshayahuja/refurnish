import { createContext, useEffect, useState } from "react";

/**
 * True for a thread kept mounted under Settings or Usage, shown as a side chat in its parent's
 * panel, or beside the chat last used in a split; its global shortcuts and listeners stand down. A thread pop-out is in the
 * front of its own window, so it is not one: its listeners go on that window.
 */
export const BackgroundThreadContext = createContext(false);

/** True only for a thread kept mounted out of sight: under Settings or Usage, or behind a focused split. */
export const HiddenThreadContext = createContext(false);

/** Closes the workspace tab of the chat it is given to. Null where chats have no tabs. */
export const CloseChatTabContext = createContext<(() => void) | null>(null);

/** True for the chat of a split that the route does not name. */
export const SecondChatContext = createContext(false);

/** True in a split too narrow for a chat and its side panel, which then takes the chat's place. */
export const NarrowPaneContext = createContext(false);
