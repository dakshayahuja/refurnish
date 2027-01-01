import type { EnvironmentId } from "@t3tools/contracts";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import { projectSearchPathTerm } from "@t3tools/shared/paletteSearch";
import { mSource, T, useGT } from "gt-react";
import { MessageSquareDashedIcon } from "~/classicIcons";
import { Fragment } from "react";

import type { MessageResolver } from "../i18n/messages";
import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import type { Project } from "../types";
import {
  buildCommandPaletteProjectMetadata,
  buildProjectActionItems,
  type CommandPaletteGroup,
  type CommandPaletteItemPin,
  type CommandPaletteMachine,
  type CommandPaletteProject,
  ITEM_ICON_CLASS,
  newThreadNoProjectIndex,
} from "./CommandPalette.logic";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { ProjectOfflineLabel } from "./ProjectEnvironmentBadge";
import { ProjectFavicon } from "./ProjectFavicon";
import { COMMAND_PALETTE_META_ICON_CLASS, CommandPaletteMetaDot } from "./ThreadCommandSubtitle";
import { textDirection } from "~/textDirection";

export interface CommandPaletteProjectLocation extends CommandPaletteMachine {
  readonly kind: "local" | "remote";
  readonly label: string;
  readonly homeDirectory: string | null;
}

export const NEW_THREAD_NO_PROJECT_VALUE = "new-thread-in:no-project";

interface ProjectItemsInput {
  readonly projectGroupByTargetKey: ReadonlyMap<string, SidebarProjectSnapshot>;
  readonly locationByEnvironmentId: ReadonlyMap<EnvironmentId, CommandPaletteProjectLocation>;
  readonly runProject: (project: CommandPaletteProject) => Promise<void>;
  readonly pin?: (project: CommandPaletteProject) => CommandPaletteItemPin | null;
}

/** A grouped project shows a nested checkout's icon when its own has none, as the sidebar does. */
function projectFaviconIcon(input: ProjectItemsInput) {
  return (project: CommandPaletteProject) => (
    <ProjectFavicon
      project={project}
      fallbackProjects={groupIconFallbacks(
        input.projectGroupByTargetKey.get(`${project.environmentId}:${project.id}`)
          ?.memberProjects ?? [],
        project,
      )}
      className={ITEM_ICON_CLASS}
    />
  );
}

/** Projects as root search results; a grouped project matches on every member. */
export function buildProjectSearchItems(
  input: ProjectItemsInput & { readonly projects: ReadonlyArray<CommandPaletteProject> },
  resolve: MessageResolver = mSource,
) {
  const membersOf = (project: CommandPaletteProject) =>
    input.projectGroupByTargetKey.get(`${project.environmentId}:${project.id}`)?.memberProjects ?? [
      project,
    ];
  return buildProjectActionItems({
    projects: input.projects,
    valuePrefix: "project",
    searchTerms: (project) =>
      buildCommandPaletteProjectMetadata(
        {
          projects: membersOf(project),
          locationByEnvironmentId: input.locationByEnvironmentId,
        },
        resolve,
      ).searchTerms,
    renderDescription: (project) => {
      const members = membersOf(project);
      const metadata = buildCommandPaletteProjectMetadata(
        {
          projects: members,
          locationByEnvironmentId: input.locationByEnvironmentId,
        },
        resolve,
      );
      return members.length > 1 ? (
        <span className="truncate">
          {metadata.environmentLabels.map((label, index) => (
            <Fragment key={label}>
              {index > 0 ? " · " : null}
              <bdi dir={textDirection(label)}>{label}</bdi>
            </Fragment>
          ))}
        </span>
      ) : (
        <ProjectLocationDescription
          location={input.locationByEnvironmentId.get(project.environmentId)}
          workspaceRoot={project.workspaceRoot}
        />
      );
    },
    renderTrailingContent: (project) =>
      input.projectGroupByTargetKey.get(`${project.environmentId}:${project.id}`)?.offline ? (
        <ProjectOfflineLabel />
      ) : null,
    icon: projectFaviconIcon(input),
    runProject: input.runProject,
    ...(input.pin ? { pin: input.pin } : {}),
  });
}

/** Projects to start a thread in or move one to, with the "No project" row in its place. */
export function buildNewThreadInProjectItems(
  input: ProjectItemsInput & {
    readonly searchScope: "group" | "project";
    readonly entries: ReadonlyArray<{
      readonly group: Pick<SidebarProjectSnapshot, "displayName" | "pinned">;
      readonly targetProject: Project;
      readonly isPreferred: boolean;
    }>;
    readonly isScratch: (project: Project) => boolean;
    readonly currentProjectKey: string | null;
    readonly noProject: Pick<CommandPaletteActionItem, "title" | "shortcutCommand" | "run"> | null;
  },
): CommandPaletteActionItem[] {
  const entries = input.entries.map((entry) => ({
    ...entry,
    isScratch: input.isScratch(entry.targetProject),
    pinned: entry.group.pinned,
  }));
  const items = buildProjectActionItems({
    projects: entries
      .filter((entry) => !entry.isScratch)
      .map(({ group, targetProject }) => ({ ...targetProject, displayName: group.displayName })),
    valuePrefix: "new-thread-in",
    searchTerms: (project) => {
      const group =
        input.searchScope === "group"
          ? input.projectGroupByTargetKey.get(`${project.environmentId}:${project.id}`)
          : undefined;
      const location = input.locationByEnvironmentId.get(project.environmentId);
      return [
        ...(group?.memberProjects.flatMap((member) => {
          const pathTerm = projectSearchPathTerm(member.workspaceRoot);
          return pathTerm ? [member.title, pathTerm] : [member.title];
        }) ?? []),
        ...(location ? [location.label] : []),
      ];
    },
    renderDescription: (project) => (
      <ProjectLocationDescription
        location={input.locationByEnvironmentId.get(project.environmentId)}
        workspaceRoot={project.workspaceRoot}
        current={input.currentProjectKey === `${project.environmentId}:${project.id}`}
      />
    ),
    renderTrailingContent: (project) => (project.offline ? <ProjectOfflineLabel /> : null),
    icon: projectFaviconIcon(input),
    runProject: input.runProject,
    ...(input.pin ? { pin: input.pin } : {}),
  });
  if (input.noProject === null) return items;
  return items.toSpliced(newThreadNoProjectIndex(entries), 0, {
    kind: "action",
    value: NEW_THREAD_NO_PROJECT_VALUE,
    searchTerms: ["no project", "without project", "none"],
    icon: <MessageSquareDashedIcon className={ITEM_ICON_CLASS} />,
    ...input.noProject,
  });
}

type PaletteItems = CommandPaletteGroup["items"];

/** The current project's machine leads, then this one; each machine keeps its own row order. */
export function orderItemsByMachine<Item extends PaletteItems[number]>(input: {
  readonly items: ReadonlyArray<Item>;
  readonly environmentIdOf: (item: Item) => EnvironmentId | null;
  readonly leading: ReadonlyArray<EnvironmentId | null>;
  /** Shown after its machine's projects. */
  readonly lastValue: string;
}): Item[] {
  const machines = new Set([...input.leading, ...input.items.map(input.environmentIdOf)]);
  const rank = new Map([...machines].map((environmentId, index) => [environmentId, index]));
  const rankOf = (item: Item) => rank.get(input.environmentIdOf(item)) ?? machines.size;
  return input.items.toSorted(
    (left, right) =>
      rankOf(left) - rankOf(right) ||
      Number(left.value === input.lastValue) - Number(right.value === input.lastValue),
  );
}

/** One group per machine, in the order the rows first name them, so the best search match leads. */
export function groupItemsByMachine(input: {
  readonly group: CommandPaletteGroup;
  readonly environmentIdOf: (item: PaletteItems[number]) => EnvironmentId | null;
  readonly locationByEnvironmentId: ReadonlyMap<EnvironmentId, CommandPaletteProjectLocation>;
}): CommandPaletteGroup[] {
  const itemsByEnvironment = new Map<EnvironmentId | null, Array<PaletteItems[number]>>();
  for (const item of input.group.items) {
    const environmentId = input.environmentIdOf(item);
    const items = itemsByEnvironment.get(environmentId);
    if (items) items.push(item);
    else itemsByEnvironment.set(environmentId, [item]);
  }
  return [...itemsByEnvironment].map(([environmentId, items]) => {
    const machine = environmentId ? input.locationByEnvironmentId.get(environmentId) : undefined;
    return {
      value: `${input.group.value}:${environmentId}`,
      label: machine?.name ?? input.group.label,
      ...(machine && { machine }),
      items,
    };
  });
}

/** A project on one line, for a list whose headings already name the machine. */
export function compactProjectItem<Item extends PaletteItems[number]>(
  item: Item,
  input: {
    readonly project: CommandPaletteProject;
    readonly location: CommandPaletteProjectLocation | undefined;
    readonly current: boolean;
  },
): Item {
  return {
    ...item,
    descriptionBelow: false,
    description: input.current ? <T context="this project is the current one">Current</T> : null,
    titleTrailingContent: (
      <span className="max-w-1/2 min-w-0 truncate text-muted-foreground/70 text-xs">
        {homeRelativePath(input.project.workspaceRoot, input.location?.homeDirectory ?? null)}
      </span>
    ),
  };
}

function homeRelativePath(path: string, home: string | null): string {
  if (!home || !path.startsWith(home)) return path;
  const rest = path.slice(home.length);
  return rest === "" || /^[\\/]/u.test(rest) ? `~${rest}` : path;
}

function ProjectLocationDescription(props: {
  readonly location: CommandPaletteProjectLocation | undefined;
  readonly workspaceRoot: string;
  readonly current?: boolean;
}) {
  const gt = useGT();
  const location: CommandPaletteProjectLocation = props.location ?? {
    kind: "remote",
    label: gt({ context: "machine location" })`Remote`,
    machine: "server",
    name: "",
    ownDevice: null,
    homeDirectory: null,
  };
  return (
    <span className="flex min-w-0 items-center gap-1">
      {props.current ? (
        <>
          <span className="shrink-0">
            <T context="this project is the current one">Current</T>
          </span>
          <CommandPaletteMetaDot />
        </>
      ) : null}
      <span className="inline-flex min-w-0 items-center gap-1">
        {location.kind === "remote" ? (
          <EnvironmentMachineIcon
            aria-hidden
            kind={location.machine}
            className={COMMAND_PALETTE_META_ICON_CLASS}
          />
        ) : null}
        <span className="truncate" dir={textDirection(location.label)}>
          {location.label}
        </span>
      </span>
      <CommandPaletteMetaDot />
      <span dir="ltr" className="min-w-0 flex-1 truncate">
        {props.workspaceRoot}
      </span>
    </span>
  );
}
