import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  experimental_useProviders,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  experimental_useSidebarThreads,
  useBbNavigate,
  useSidebarThreadDraftIds,
  type PluginNavPanelProps,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "./ui/icon";
import { SidebarChildToggleChevron } from "./sidebar/SidebarChildToggleChevron";
import { WorkspaceGlyph } from "./ui/workspace-icon-picker";
import { COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS, COARSE_POINTER_ROW_ACTION_SIZE_CLASS, COARSE_POINTER_ROW_HEIGHT_CLASS } from "./ui/coarse-pointer-sizing";
import { LIST_HOVER_TRANSITION } from "./ui/motion";
import { cn } from "../lib/utils";
import { useCollapsedKeys } from "../hooks/useCollapsedKeys";
import { sidebarContract } from "../src/sidebar-contract";
import { groupSidebar, projectGroupHasActive, type SidebarThreadNode, type ThreadHome } from "../src/sidebar-model";
import { WORKSPACES_MANAGE_SUB_PATH, workspaceComposeSubPath, workspacePanelHref, workspaceRoute, workspaceSubPath, workspaceThreadId, workspaceThreadSubPath } from "../src/workspace-routes";
import { DEFAULT_ROW_ACTIONS, THREAD_LIST_PLUGIN, threadListPreferences } from "../src/thread-list-preferences";
import { CustomizeRowActions } from "./workspace-row-actions";
import { SidebarControlButton, SidebarRowControls } from "./sidebar/SidebarRowControls";
import { ThreadRow } from "./sidebar/ThreadRow";
import { TooltipProvider } from "./sidebar/tooltip";
import {
  SIDEBAR_HOVER_ACTIONS_CLASS,
  SIDEBAR_HOVER_ACTIONS_FADE_CLASS,
  SIDEBAR_HOVER_ACTIONS_MOBILE_ALWAYS_VALUE,
  SIDEBAR_HOVER_ACTIONS_ROW_CLASS,
} from "./sidebar/sidebar-hover-actions";
import {
  SIDEBAR_CONTROL_BUTTON_CLASS,
  SIDEBAR_ROW_ACCENT_STATE_CLASS,
  SIDEBAR_ROW_BASE_CLASS,
  SIDEBAR_ROW_INTERACTIVE_STATE_CLASS,
  SIDEBAR_ROW_SELECTED_STATE_CLASS,
  SIDEBAR_STANDARD_ROW_PADDING_CLASS,
} from "./sidebar/sidebar-row-classes";

const activeLifecycles = ["active"] as const;
const allLifecycles = ["active", "archived"] as const;
const iconButton = "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring";

function BranchRow({ name, expanded, toggle, icon, glyph, overview, active, busy, primaryAction }: {
  name: string;
  expanded: boolean;
  toggle: () => void;
  icon: string;
  glyph?: ReactNode;
  overview?: { href: string; onClick: (event: MouseEvent<HTMLAnchorElement>) => void };
  active?: boolean;
  busy?: boolean;
  primaryAction?: ReactNode;
}) {
  // Standard SidebarSectionRow layout: an overlay button handles row clicks, the visible label is
  // inert, and the chevron trails the name with its own hover highlight.
  const label = <>{glyph ?? <Icon name={icon} aria-hidden="true" className={cn(COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS, "text-muted-foreground")} />}
    <span className="min-w-0 truncate">{name}</span></>;
  const chevron = <SidebarChildToggleChevron isCollapsed={!expanded}
    expandLabel={`Expand ${name}`} collapseLabel={`Collapse ${name}`} onToggle={toggle} />;
  const overlayClass = "absolute inset-0 rounded-md outline-none ring-sidebar-ring focus-visible:ring-2";
  return <div className={cn(SIDEBAR_HOVER_ACTIONS_ROW_CLASS, SIDEBAR_ROW_BASE_CLASS, LIST_HOVER_TRANSITION, COARSE_POINTER_ROW_HEIGHT_CLASS,
    active ? SIDEBAR_ROW_SELECTED_STATE_CLASS : [SIDEBAR_ROW_INTERACTIVE_STATE_CLASS, SIDEBAR_ROW_ACCENT_STATE_CLASS],
    "relative gap-0")}>
    {overview
      ? <a {...overview} aria-label={name} aria-current={active ? "page" : undefined} className={overlayClass} />
      : <button type="button" aria-hidden="true" tabIndex={-1} onClick={toggle} className={overlayClass} />}
    <span data-sidebar-rename-anchor="" aria-expanded={expanded}
      className={cn("pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-1.5 self-stretch text-left", SIDEBAR_STANDARD_ROW_PADDING_CLASS)}>
      {label}
      {chevron}
    </span>
    {(primaryAction || busy) ? <span className="flex shrink-0 items-center justify-end">
      <span className={cn("relative shrink-0 [@media(hover:none)]:flex [@media(hover:none)]:w-auto [@media(hover:none)]:items-center", COARSE_POINTER_ROW_ACTION_SIZE_CLASS)}>
        {busy ? <span data-sidebar-project-busy="" role="status" aria-label={`${name} has working threads`} className={cn(primaryAction && SIDEBAR_HOVER_ACTIONS_FADE_CLASS,
          "absolute inset-0 flex items-center justify-center [@media(hover:none)]:static [@media(hover:none)]:opacity-100")}>
          <Icon name="Loading" aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none text-muted-foreground/50" />
        </span> : null}
        {primaryAction ? <div data-sidebar-hover-actions-mobile={SIDEBAR_HOVER_ACTIONS_MOBILE_ALWAYS_VALUE}
          className={cn(SIDEBAR_HOVER_ACTIONS_CLASS, "absolute inset-y-0 right-0 z-10 flex items-center justify-end [@media(hover:none)]:static")}>
          <SidebarRowControls primaryAction={primaryAction}>{null}</SidebarRowControls>
        </div> : null}
      </span>
    </span> : null}
  </div>;
}

function ArchivedFooter({ archived }: { archived: ReturnType<typeof experimental_useSidebarThreads>["experimental_archived"] }) {
  if (!archived) return null;
  if (archived.status === "loading") return <p className="px-2 py-1 text-xs text-muted-foreground">Loading archived threads…</p>;
  if (archived.status === "error") return <p role="alert" className="px-2 py-1 text-xs text-destructive">Could not load archived threads.</p>;
  if (!archived.hasNextPage && !archived.isFetchNextPageError) return null;
  return <button type="button" disabled={archived.isFetchingNextPage} onClick={() => void archived.fetchNextPage()}
    className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted">
    {archived.isFetchingNextPage ? "Loading more…" : archived.isFetchNextPageError ? "Retry loading archived threads" : "Show more archived threads"}
  </button>;
}

export function WorkspaceSidebar({ subPath }: PluginNavPanelProps) {
  const navigate = useBbNavigate();
  const activeThreadId = workspaceThreadId(subPath);
  const selectedWorkspaceId = workspaceRoute(subPath)?.id;
  const [customizing, setCustomizing] = useState(false);
  const preferences = experimental_useRpcQuery({ contract: threadListPreferences, pluginId: THREAD_LIST_PLUGIN, method: "listPreferences", input: null });
  const updatePreference = experimental_useRpcMutation({ contract: threadListPreferences, pluginId: THREAD_LIST_PLUGIN, method: "setPreference" });
  const { rowActions: actionKeys = DEFAULT_ROW_ACTIONS, showProviderIcons = true, showRowMetadata = false } = preferences.data?.preferences ?? {};
  function customize() {
    setCustomizing(true);
    void preferences.refetch();
  }
  const [includeArchived, setIncludeArchived] = useState(false);
  const { collapsed, toggle } = useCollapsedKeys();
  const { projects, threads, status, experimental_archived: archived } = experimental_useSidebarThreads({
    experimental_lifecycles: includeArchived ? allLifecycles : activeLifecycles,
  });
  const { providers } = experimental_useProviders();
  const draftThreadIds = useSidebarThreadDraftIds();
  const providersById = useMemo(() => new Map(providers.map((provider) => [provider.id, provider])), [providers]);
  const membership = experimental_useRpcQuery({ contract: sidebarContract, method: "sidebar", input: null });
  const visibleLifecycle = useMemo(() => includeArchived ? threads : threads.filter((thread) => !thread.isArchived), [includeArchived, threads]);
  const groups = useMemo(() => groupSidebar(membership.data, projects, visibleLifecycle), [membership.data, projects, visibleLifecycle]);
  const hiddenChildren = useMemo(() => {
    const byParent = new Map<string, PluginSidebarThread[]>();
    for (const thread of visibleLifecycle) {
      if (!thread.isHidden || !thread.parentThreadId) continue;
      const siblings = byParent.get(thread.parentThreadId);
      if (siblings) siblings.push(thread);
      else byParent.set(thread.parentThreadId, [thread]);
    }
    return byParent;
  }, [visibleLifecycle]);
  const busyProjectKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const workspace of groups) {
      for (const project of workspace.projects) {
        if (projectGroupHasActive(project.threadTree, hiddenChildren)) keys.add(`${workspace.id}/${project.id}`);
      }
    }
    return keys;
  }, [groups, hiddenChildren]);

  // A thread can appear in multiple expanded workspaces, but gets just one shortcut target.
  const shortcutTargets = new Set<string>();
  const navRef = useRef<HTMLElement | null>(null);
  const [pendingJump, setPendingJump] = useState<{ threadId: string; homeKey: string } | null>(null);
  // The expansion lands in the same commit as the nested copy's button, so focus moves after paint.
  useEffect(() => {
    if (!pendingJump) return;
    const target = navRef.current?.querySelector<HTMLElement>(
      `[data-sidebar-thread-id="${pendingJump.threadId}"][data-sidebar-thread-home="${pendingJump.homeKey}"]`,
    );
    target?.scrollIntoView?.({ block: "nearest" });
    target?.focus();
  }, [pendingJump]);
  function jumpToThreadHome(threadId: string, home: ThreadHome): void {
    const workspaceKey = `workspace:${home.workspaceId}`;
    const projectKey = `${workspaceKey}/${home.groupId}`;
    if (collapsed.has(workspaceKey)) toggle(workspaceKey);
    if (collapsed.has(projectKey)) toggle(projectKey);
    setPendingJump({ threadId, homeKey: home.key });
    // Sidebar selection is derived from the active route, so revealing the native row is
    // not enough: without navigating, the sidebar keeps highlighting the thread the
    // jump started from instead of the one being jumped to.
    navigate.toPluginPanel("workspaces", { subPath: workspaceThreadSubPath(threadId) });
  }
  function renderThread({ thread, children, foreign, home }: SidebarThreadNode, workspaceId: string): ReactNode {
    const shortcutTarget = !foreign && !shortcutTargets.has(thread.id);
    if (!foreign) shortcutTargets.add(thread.id);
    const hidden = hiddenChildren.get(thread.id);
    // Threads can appear in multiple workspaces; collapsing one occurrence collapses the thread everywhere.
    const hasChildren = children.length > 0;
    const threadKey = `thread:${thread.id}`;
    const isCollapsed = collapsed.has(threadKey);
    return <ThreadRow key={thread.id} thread={thread} hiddenThreads={hidden} hiddenChildrenHaveDraft={hidden?.some(({ id }) => draftThreadIds.has(id)) ?? false}
      provider={showProviderIcons ? providersById.get(thread.providerId) : undefined} showRowMetadata={showRowMetadata}
      isActive={thread.id === activeThreadId} shortcutTarget={shortcutTarget} actionKeys={actionKeys} onCustomize={customize}
      hasChildren={hasChildren} isCollapsed={isCollapsed} onToggleCollapsed={hasChildren ? () => toggle(threadKey) : undefined}
      foreign={foreign} homeKey={foreign || !home || home.workspaceId !== workspaceId ? undefined : home.key}
      onJumpToHome={foreign && home ? () => jumpToThreadHome(thread.id, home) : undefined}>
      {hasChildren && !isCollapsed ? <ul role="list" className="mt-0.5 ml-2 space-y-0.5 border-l border-border pl-1.5">{children.map((node) => renderThread(node, workspaceId))}</ul> : null}
    </ThreadRow>;
  }

  return <TooltipProvider><nav ref={navRef} aria-label="Workspace threads" className="space-y-0.5 px-2 pb-3 pt-1 text-sm">
    <div className="flex items-center justify-between gap-1 px-1 pb-1 text-xs text-muted-foreground">
      <span className="font-medium">Workspaces</span>
      <div className="flex items-center gap-0.5">
        <button type="button" title="Create a workspace" aria-label="Create a workspace" className={iconButton}
          onClick={() => navigate.toPluginPanel("workspaces", { subPath: "new" })}>
          <Icon name="Plus" className="size-4" />
        </button>
        <button type="button" title="Show archived threads" aria-label="Show archived threads" aria-pressed={includeArchived}
          className={`${iconButton} aria-pressed:bg-muted aria-pressed:text-foreground`} onClick={() => setIncludeArchived(!includeArchived)}>
          <Icon name="Archive" className="size-4" />
        </button>
        <button type="button" title="Manage workspaces" aria-label="Manage workspaces" className={iconButton}
          onClick={() => navigate.toPluginPanel("workspaces", { subPath: WORKSPACES_MANAGE_SUB_PATH })}>
          <Icon name="Settings" className="size-4" />
        </button>
      </div>
    </div>
    {membership.error ? <p role="status" className="px-2 py-1 text-xs text-muted-foreground">Could not load workspaces. <button type="button" className="underline" onClick={() => void membership.refetch()}>Retry</button></p> : null}
    {status === "error" ? <p role="status" className="px-2 py-1 text-xs text-destructive">Could not load threads.</p> : null}
    {status === "loading" || membership.isLoading ? <p className="px-2 py-1 text-xs text-muted-foreground">Loading workspace threads…</p> : null}
    {groups.map((workspace) => {
      const workspaceKey = `workspace:${workspace.id}`;
      const workspaceOpen = !collapsed.has(workspaceKey);
      const synthetic = workspace.id === "unassigned";
      const overview = workspaceSubPath(workspace.id);
      return <section key={workspace.id} aria-label={workspace.name}>
        <BranchRow name={workspace.name} icon="Layers" glyph={synthetic ? undefined : <WorkspaceGlyph name={workspace.icon} className={cn(COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS, "shrink-0 text-muted-foreground")} />} expanded={workspaceOpen} toggle={() => toggle(workspaceKey)} active={selectedWorkspaceId === workspace.id}
          overview={synthetic ? undefined : {
            href: workspacePanelHref(overview),
            onClick: (event) => {
              if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
              event.preventDefault(); navigate.toPluginPanel("workspaces", { subPath: overview });
            },
          }} primaryAction={synthetic ? undefined : <SidebarControlButton label={`Settings for ${workspace.name}`} icon="Settings"
            onClick={() => navigate.toPluginPanel("workspaces", { subPath: workspaceSubPath(workspace.id, true) })} />} />
        {workspaceOpen ? <div className="mt-0.5 ml-2 space-y-0.5 border-l border-border pl-1.5">
          {workspace.projects.length === 0 ? <p className="px-2 py-1 text-xs text-muted-foreground">No projects</p> : null}
          {workspace.projects.map((project) => {
            const projectKey = `${workspaceKey}/${project.id}`;
            const projectOpen = !collapsed.has(projectKey);
            const projectId = project.composeProjectId;
            return <section key={project.id} aria-label={project.name}>
              <BranchRow name={project.name} expanded={projectOpen} toggle={() => toggle(projectKey)} icon={project.id === "sessions" ? "FolderGit" : "Folder"}
                busy={busyProjectKeys.has(`${workspace.id}/${project.id}`)}
                primaryAction={projectId ? <SidebarControlButton label={`New thread in ${project.name}`} icon="Plus"
                  onClick={() => {
                    if (!projectOpen) toggle(projectKey);
                    navigate.toPluginPanel("workspaces", { subPath: workspaceComposeSubPath(projectId) });
                  }} /> : undefined} />
              {projectOpen && project.threadTree.length > 0 ? <ul role="list" className="mt-0.5 ml-2 space-y-0.5 pl-1">{project.threadTree.map((node) => renderThread(node, workspace.id))}</ul> : null}
            </section>;
          })}
        </div> : null}
      </section>;
    })}
    {includeArchived ? <ArchivedFooter archived={archived} /> : null}
    {customizing ? <CustomizeRowActions keys={actionKeys} loading={preferences.isLoading} loadFailed={Boolean(preferences.error && !preferences.data)}
      onRetry={() => void preferences.refetch()} onClose={() => setCustomizing(false)} onSave={async (value) => {
        await updatePreference.mutate({ key: "rowActions", value });
        await preferences.refetch();
      }} /> : null}
  </nav></TooltipProvider>;
}
