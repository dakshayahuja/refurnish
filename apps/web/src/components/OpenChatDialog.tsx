import { useAtomValue } from "@effect/atom-react";
import {
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterSearchableThreads } from "@t3tools/client-runtime/state/thread-search";
import { threadLinkMatcher } from "@t3tools/client-runtime/thread-link-picker";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { MessageSquareIcon } from "~/classicIcons";
import { useProjects } from "~/state/entities";
import { useConnectedEnvironmentIds } from "~/state/environments";
import { useThreadSearch } from "~/state/queries";
import { environmentThreadShells } from "~/state/threads";
import { textDirection } from "~/textDirection";
import { ProjectFavicon } from "./ProjectFavicon";
import {
  Command,
  CommandDialog,
  CommandDialogPopup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command";
import { PickerRowContent } from "./ui/picker-row-content";

const MAX_RESULTS = 60;

/** Search over every chat, to open one in a tab or beside the chat on screen. */
export function OpenChatDialog({
  label,
  excludeKeys,
  onClose,
  onSelect,
}: {
  readonly label: string;
  readonly excludeKeys: ReadonlyArray<string | undefined>;
  readonly onClose: () => void;
  readonly onSelect: (thread: EnvironmentThreadShell) => void;
}) {
  return (
    <CommandDialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <CommandDialogPopup aria-label={label}>
        <ChatPicker label={label} excludeKeys={excludeKeys} onSelect={onSelect} />
      </CommandDialogPopup>
    </CommandDialog>
  );
}

function ChatPicker({
  label,
  excludeKeys,
  onSelect,
}: {
  readonly label: string;
  readonly excludeKeys: ReadonlyArray<string | undefined>;
  readonly onSelect: (thread: EnvironmentThreadShell) => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const shells = useAtomValue(environmentThreadShells.visibleThreadShellsAtom);
  // Brings older settled chats that match into the shells, which may leave them out.
  const search = useThreadSearch(useConnectedEnvironmentIds(), query, { titlesOnly: true });
  const projects = new Map(
    useProjects().map((project) => [
      scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
      project,
    ]),
  );
  const projectOf = (thread: EnvironmentThreadShell) =>
    projects.get(scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId)));
  const matches = threadLinkMatcher(query);
  const threads = filterSearchableThreads(shells)
    .filter(
      (thread) =>
        thread.archivedAt === null &&
        !excludeKeys.includes(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))) &&
        matches(`${thread.title} ${projectOf(thread)?.title ?? ""}`),
    )
    .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, MAX_RESULTS);
  return (
    <Command mode="none" value={query} onValueChange={setQuery} aria-label={label}>
      <CommandInput placeholder={label} />
      <CommandList className="max-h-96 overflow-y-auto">
        {threads.length === 0 ? (
          <div role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">
            {search.isPending ? <T>Searching…</T> : <T>No chats found</T>}
          </div>
        ) : (
          threads.map((thread) => {
            const project = projectOf(thread);
            const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
            return (
              <CommandItem key={key} value={key} onClick={() => onSelect(thread)}>
                <PickerRowContent
                  icon={
                    project ? (
                      <ProjectFavicon project={project} className="size-4 shrink-0" />
                    ) : (
                      <MessageSquareIcon aria-hidden className="size-4 shrink-0" />
                    )
                  }
                  title={
                    <span className="truncate" dir={textDirection(thread.title)}>
                      {thread.title || gt`Untitled thread`}
                    </span>
                  }
                />
                {project ? (
                  <span
                    className="max-w-40 truncate text-xs text-muted-foreground"
                    dir={textDirection(project.title)}
                  >
                    {project.title}
                  </span>
                ) : null}
              </CommandItem>
            );
          })
        )}
      </CommandList>
    </Command>
  );
}
