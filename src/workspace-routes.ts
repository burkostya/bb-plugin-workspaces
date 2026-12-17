export const WORKSPACES_MANAGE_SUB_PATH = "manage";

export function workspaceSubPath(id: string, settings = false) {
  return `workspace/${id}${settings ? "/settings" : ""}`;
}

export function workspaceRoute(subPath: string): { id: string; settings: boolean } | null {
  const match = /^workspace\/(ws_[a-zA-Z0-9_-]+)(\/settings)?$/.exec(subPath);
  return match?.[1] ? { id: match[1], settings: Boolean(match[2]) } : null;
}

export function workspaceComposeSubPath(projectId: string): string {
  return `compose/${encodeURIComponent(projectId)}`;
}

export function workspaceComposeProjectId(subPath: string): string | null {
  return /^compose\/(proj_[a-zA-Z0-9_-]+)$/.exec(subPath)?.[1] ?? null;
}

export function workspaceThreadSubPath(threadId: string): string {
  return `thread/${encodeURIComponent(threadId)}`;
}

export function workspaceThreadId(subPath: string): string | null {
  return /^thread\/(thr_[a-zA-Z0-9_-]+)$/.exec(subPath)?.[1] ?? null;
}

/** Home-style route for a thread id; projectless form keeps the memory portable. */
export function workspaceThreadRoutePath(threadId: string): string {
  return `/threads/${encodeURIComponent(threadId)}`;
}

/** Reads a thread id back out of a stored Home route path, either form. */
export function workspaceThreadIdFromRoutePath(routePath: string | null): string | null {
  if (routePath === null) return null;
  const match = /\/threads\/(thr_[a-zA-Z0-9_-]+)(?:[/?#]|$)/.exec(routePath);
  return match?.[1] ?? null;
}

export function workspacePanelHref(subPath: string): string {
  return `/plugins/workspaces/workspaces${subPath ? `/${subPath}` : ""}`;
}
