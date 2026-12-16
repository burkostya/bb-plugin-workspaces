import type { PluginSidebarProject, PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { WorkspaceSidebarData } from "./sidebar-contract";

/** Where a thread lives natively: the workspace section and project branch that render it. */
export type ThreadHome = {
  workspaceId: string;
  groupId: string;
  key: string;
};

export type SidebarThreadNode = {
  thread: PluginSidebarThread;
  children: SidebarThreadNode[];
  /** True on the extra nested copy of a thread whose parent lives in another group. */
  foreign?: boolean;
  home?: ThreadHome;
};

export type SidebarProjectGroup = {
  id: string;
  name: string;
  composeProjectId?: string;
  threadTree: SidebarThreadNode[];
};

export type SidebarWorkspaceGroup = {
  id: string;
  name: string;
  icon: string;
  projects: SidebarProjectGroup[];
};

const workInProgress = new Set(["starting", "active", "stopping"]);

function threadIsBusy(thread: PluginSidebarThread): boolean {
  return workInProgress.has(thread.status);
}

/**
 * Whether a project group's subtree holds a busy thread: any visible descendant
 * with a work-in-progress status, plus hidden children that are themselves busy
 * (visible children of hidden parents already live at the tree's roots).
 */
export function projectGroupHasActive(
  tree: readonly SidebarThreadNode[],
  hiddenChildren?: ReadonlyMap<string, readonly PluginSidebarThread[]>,
): boolean {
  const walk = (nodes: readonly SidebarThreadNode[]): boolean => nodes.some((node) => {
    if (threadIsBusy(node.thread)) return true;
    if (hiddenChildren?.get(node.thread.id)?.some(threadIsBusy)) return true;
    return walk(node.children);
  });
  return walk(tree);
}

function compareThreads(left: PluginSidebarThread, right: PluginSidebarThread): number {
  return Number(right.isPinned) - Number(left.isPinned)
    || Number(workInProgress.has(right.status)) - Number(workInProgress.has(left.status))
    || right.updatedAt - left.updatedAt || left.id.localeCompare(right.id);
}

function buildThreadTree(threads: PluginSidebarThread[]): SidebarThreadNode[] {
  const nodes = threads.sort(compareThreads).map((thread): SidebarThreadNode => ({ thread, children: [] }));
  const byId = new Map(nodes.map((node) => [node.thread.id, node]));
  const roots: SidebarThreadNode[] = [];
  for (const node of byId.values()) {
    const parent = node.thread.parentThreadId ? byId.get(node.thread.parentThreadId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  // Keep malformed parent cycles reachable without rendering a thread twice.
  const visited = new Set<SidebarThreadNode>();
  function visit(node: SidebarThreadNode): boolean {
    if (visited.has(node)) return false;
    visited.add(node);
    node.children = node.children.filter(visit);
    return true;
  }
  roots.forEach(visit);
  for (const node of byId.values()) if (visit(node)) roots.push(node);
  return roots.sort((left, right) => compareThreads(left.thread, right.thread));
}

function threadHome(
  thread: PluginSidebarThread,
  workspaces: readonly { id: string; projectIds: readonly string[] }[],
  sessionById: ReadonlyMap<string, string>,
): ThreadHome {
  const session = sessionById.get(thread.id);
  if (session) return { workspaceId: session, groupId: "sessions", key: `${session}|sessions` };
  const workspaceId = workspaces.find((workspace) => workspace.projectIds.includes(thread.projectId))?.id ?? "unassigned";
  const groupId = `project:${thread.projectId}`;
  return { workspaceId, groupId, key: `${workspaceId}|${groupId}` };
}

/** A normal thread belongs to its BB project; a workspace only adds a view of it. */
export function groupSidebar(
  data: WorkspaceSidebarData | undefined,
  projects: readonly PluginSidebarProject[],
  threads: readonly PluginSidebarThread[],
): SidebarWorkspaceGroup[] {
  const members = new Set<string>();
  const workspaces = data?.workspaces ?? [];
  const workspacesBySessionThread = new Map(data?.sessions.map(({ threadId, workspaceId }) => [threadId, workspaceId]));
  const projectsById = new Map(projects.map((project) => [project.id, project]));
  const threadsByProject = new Map<string, PluginSidebarThread[]>();
  const threadsByWorkspaceSession = new Map<string, PluginSidebarThread[]>();
  for (const thread of threads) {
    if (thread.isHidden) continue;
    const workspaceId = workspacesBySessionThread.get(thread.id);
    const groups = workspaceId ? threadsByWorkspaceSession : threadsByProject;
    const key = workspaceId ?? thread.projectId;
    const group = groups.get(key);
    if (group) group.push(thread);
    else groups.set(key, [thread]);
  }
  const projectTrees = new Map([...threadsByProject].map(([id, group]) => [id, buildThreadTree(group)]));

  function projectGroup(id: string): SidebarProjectGroup {
    return {
      id: `project:${id}`,
      name: projectsById.get(id)?.name ?? (id === "proj_personal" ? "Personal" : id),
      composeProjectId: projectsById.has(id) && id !== data?.hubProjectId ? id : undefined,
      threadTree: projectTrees.get(id) ?? [],
    };
  }

  const groups = workspaces.map(({ id, name, icon, projectIds }) => {
    const projectGroups = projectIds.flatMap((projectId) => {
      if (!projectsById.has(projectId) && !threadsByProject.has(projectId)) return [];
      members.add(projectId);
      return [projectGroup(projectId)];
    });
    const sessions = threadsByWorkspaceSession.get(id);
    if (sessions?.length) projectGroups.push({ id: "sessions", name: "Multi-repo sessions", threadTree: buildThreadTree(sessions) });
    return { id, name, icon, projects: projectGroups };
  });
  const remaining = [...new Set([...projectsById.keys(), ...threadsByProject.keys()])]
    .filter((id) => !members.has(id) && (id !== data?.hubProjectId || threadsByProject.has(id)))
    .map(projectGroup);
  if (remaining.length) groups.push({ id: "unassigned", name: "Without a workspace", icon: "", projects: remaining });

  // A child whose parent lives in another group is invisible in the tree built per group, so the
  // relationship is shown by nesting a dimmed copy under the parent as well; the native row stays
  // where the thread belongs. Only direct children are copied: a foreign copy carries no subtree.
  const homeByThread = new Map(threads.filter((thread) => !thread.isHidden)
    .map((thread) => [thread.id, threadHome(thread, workspaces, workspacesBySessionThread)]));
  const threadById = new Map(threads.filter((thread) => !thread.isHidden).map((thread) => [thread.id, thread]));
  const foreignByParent = new Map<string, SidebarThreadNode[]>();
  for (const thread of threadById.values()) {
    if (!thread.parentThreadId) continue;
    const parent = threadById.get(thread.parentThreadId);
    if (!parent) continue;
    const home = homeByThread.get(thread.id)!;
    if (homeByThread.get(parent.id)!.key === home.key) continue;
    const copies = foreignByParent.get(parent.id) ?? [];
    copies.push({ thread, children: [], foreign: true, home });
    foreignByParent.set(parent.id, copies);
  }
  for (const copies of foreignByParent.values()) copies.sort((left, right) => compareThreads(left.thread, right.thread));
  function attachForeign(nodes: SidebarThreadNode[]): void {
    for (const node of nodes) {
      node.home ??= homeByThread.get(node.thread.id);
      const copies = foreignByParent.get(node.thread.id);
      if (copies?.length) {
        // Project trees are shared by every workspace listing the project, so attach at most once.
        const missing = copies.filter((copy) => !node.children.some((existing) => existing.thread.id === copy.thread.id));
        if (missing.length) {
          node.children.push(...missing);
          node.children.sort((left, right) => compareThreads(left.thread, right.thread));
        }
      }
      if (!node.foreign) attachForeign(node.children);
    }
  }
  for (const workspace of groups) for (const project of workspace.projects) attachForeign(project.threadTree);
  return groups;
}
