import { randomUUID } from "node:crypto";
import { PluginCliError, cliCommand, defineCli, type PluginCliRegistration, type PluginCliResult } from "@get-bb/plugin-sdk";
import { uniqueAlias, type SessionSnapshot, type Workspace, type WorkspaceDraft, type WorkspaceRepository } from "./contracts";
import { workspaceDisplayPath } from "./workspace-storage";

export type ProjectSummary = { id: string; name: string; sources: Array<{ hostId: string; isDefault: boolean }> };

export type RepositoryStatus = {
  clean: boolean;
  head: string;
  aheadOfBase: boolean;
  changedFiles: Array<{ path: string; status: string }>;
};

export type StartSessionInput = {
  workspaceId: string;
  expectedRevision: number;
  hostId: string;
  projectIds: string[];
  prompt: string;
  name?: string;
  requestKey: string;
};

/**
 * The `bb workspaces` CLI. The plugin factory injects store access, the
 * reconciled session list and change notification so this module stays free
 * of plugin plumbing. Mutations read the current revision, call the store and
 * notify the UI; stale revisions surface as `revision_conflict`.
 */
export interface WorkspacesCliData {
  /** All workspaces including archived ones, in sidebar order. */
  listWorkspaces(): Workspace[];
  /** One workspace; throws when the id is unknown. */
  getWorkspace(id: string): Workspace;
  /** Sessions with fresh reconciliation errors, for `sessions`. */
  listSessions(): Promise<SessionSnapshot[]>;
  /** Cheap raw session snapshots, for per-workspace counters. */
  listSessionSnapshots(): SessionSnapshot[];
  /** BB projects available to workspaces (the synthetic one excluded). */
  listProjects(): Promise<ProjectSummary[]>;
  /** Creates a workspace under the configured directory and notifies the UI. */
  createWorkspace(draft: WorkspaceDraft): Promise<Workspace>;
  /** Read-modify-write update; throws on a stale revision. */
  updateWorkspace(id: string, expectedRevision: number, draft: WorkspaceDraft): Promise<Workspace>;
  setPinned(id: string, expectedRevision: number, pinned: boolean): Promise<Workspace>;
  setArchived(id: string, expectedRevision: number, archived: boolean): Promise<Workspace>;
  removeWorkspace(id: string, expectedRevision: number): Promise<void>;
  /** Prepares worktrees and spawns the session thread; on failure returns the failed session row. */
  startSession(input: StartSessionInput): Promise<SessionSnapshot>;
  renameSession(id: string, name: string): Promise<{ session: SessionSnapshot; threadTitleUpdated: boolean }>;
  archiveSession(id: string): Promise<SessionSnapshot>;
  cleanupSession(id: string): Promise<SessionSnapshot>;
  repositoryStatus(sessionId: string, projectId: string): Promise<RepositoryStatus>;
}

const jsonOption = {
  type: "boolean" as const,
  description: "Emit machine-readable JSON on stdout",
};

const workspaceIdPositional = {
  name: "workspace-id",
  description: "Workspace id (ws_…)",
  required: true as const,
};

function countSessions(sessions: SessionSnapshot[], workspaceId: string): number {
  return sessions.filter((session) => session.workspaceId === workspaceId).length;
}

/** The path a user opens for this workspace, or null for an unbound legacy row. */
function workspacePath(workspace: Workspace): string | null {
  return workspace.directoryPath === null ? null : workspaceDisplayPath({ directory: workspace.directoryPath, workspaceId: workspace.id });
}

function workspaceMarkers(workspace: Workspace): string {
  const markers: string[] = [];
  if (workspace.pinned) markers.push("pinned");
  if (workspace.archivedAt !== null) markers.push("archived");
  return markers.length > 0 ? `  [${markers.join(", ")}]` : "";
}

function formatWorkspaceRow(workspace: Workspace, sessionCount: number): string {
  const sessions = sessionCount > 0 ? `  ${sessionCount} sessions` : "";
  const path = workspacePath(workspace);
  const directory = path !== null ? `  ${path}` : "";
  return `${workspace.id}  ${workspace.name}  (${workspace.repositories.length} repos)${sessions}${workspaceMarkers(workspace)}${directory}`;
}

function formatSessionRow(session: SessionSnapshot): string {
  const name = session.name ?? "Unnamed session";
  return `${session.id}  ${session.state}  ${session.workspaceName} · ${name}${session.error ? `  ERROR: ${session.error}` : ""}`;
}

function formatWorkspaceState(workspace: Workspace, sessionCount: number): string {
  return [
    `revision ${workspace.revision}`,
    workspace.pinned ? "pinned" : "unpinned",
    ...(workspace.archivedAt !== null ? ["archived"] : []),
    `${sessionCount} ${sessionCount === 1 ? "session" : "sessions"}`,
  ].join(" · ");
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function requireWorkspace(data: WorkspacesCliData, id: string): Workspace {
  try {
    return data.getWorkspace(id);
  } catch {
    throw new PluginCliError(`Workspace ${id} was not found`, {
      code: "workspace_not_found",
      hint: "Run `bb workspaces list` to see workspace ids.",
    });
  }
}

/** Stale revisions are a normal race with the UI; anything else keeps its stack trace. */
function wrapMutationError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (/stale|no longer exists/i.test(message)) {
    return new PluginCliError(message, {
      code: "revision_conflict",
      hint: "The workspace changed while this command ran; re-run it to act on the latest revision.",
    });
  }
  if (/Session .* was not found/.test(message)) {
    return new PluginCliError(message, {
      code: "session_not_found",
      hint: "Run `bb workspaces sessions` to see session ids.",
    });
  }
  if (/not fully prepared|Archive the session|cannot be archived again|Session host is unavailable|Repository checkout is not ready|are not in this workspace|only once|synthetic Workspaces project|has no source on the selected host/i.test(message)) {
    return new PluginCliError(message, { code: "invalid_value" });
  }
  return error instanceof Error ? error : new Error(message);
}

async function runMutation<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw wrapMutationError(error);
  }
}

function projectHint(projects: ProjectSummary[]): string {
  if (projects.length === 0) return "No BB projects are available yet.";
  const listed = projects.slice(0, 10).map((project) => project.name);
  const rest = projects.length - listed.length;
  return `Available projects: ${listed.join(", ")}${rest > 0 ? `, and ${rest} more` : ""}.`;
}

async function resolveRepositories(values: string[], projects: ProjectSummary[]): Promise<Array<{ projectId: string; alias: string }>> {
  const taken = new Set<string>();
  const seen = new Set<string>();
  const repositories: Array<{ projectId: string; alias: string }> = [];
  for (const value of values) {
    const matches = projects.filter((project) => project.id === value || project.name === value);
    if (matches.length === 0) {
      throw new PluginCliError(`BB project "${value}" was not found`, { code: "project_not_found", hint: projectHint(projects) });
    }
    if (matches.length > 1) {
      throw new PluginCliError(`BB project "${value}" is ambiguous`, {
        code: "project_not_found",
        hint: `Use a project id instead: ${matches.map((project) => `${project.name} = ${project.id}`).join(", ")}.`,
      });
    }
    const project = matches[0]!;
    if (seen.has(project.id)) continue;
    seen.add(project.id);
    const alias = uniqueAlias(project.name, taken);
    taken.add(alias);
    repositories.push({ projectId: project.id, alias });
  }
  return repositories;
}

function workspaceResult(workspace: Workspace, json: boolean | undefined, verb: string): PluginCliResult {
  if (json) return { exitCode: 0, stdout: JSON.stringify(workspace, null, 2) };
  const lines = [`${verb} ${workspace.name} (${workspace.id})`];
  lines.push(workspace.repositories.length > 0
    ? `  repositories: ${workspace.repositories.map((repository) => repository.alias).join(", ")}`
    : "  (empty workspace)");
  const path = workspacePath(workspace);
  if (path !== null) lines.push(`  directory: ${path}`);
  return { exitCode: 0, stdout: lines.join("\n") };
}

const SESSION_STATES = ["draft", "preparing", "active", "failed", "archived", "cleaned"] as const;

const sessionIdPositional = {
  name: "session-id",
  description: "Session id (session_\u2026)",
  required: true as const,
};

function sessionResult(session: SessionSnapshot, json: boolean | undefined, verb: string): PluginCliResult {
  if (json) return { exitCode: 0, stdout: JSON.stringify(session, null, 2) };
  const lines = [`${verb} ${session.name ?? session.id} (${session.id})`];
  lines.push(`  workspace: ${session.workspaceName} (${session.workspaceId ?? "-"})`);
  lines.push(`  state: ${session.state}`);
  if (session.hostId) lines.push(`  host: ${session.hostId}`);
  if (session.rootPath) lines.push(`  root: ${session.rootPath}`);
  if (session.threadId) lines.push(`  thread: ${session.threadId}`);
  if (session.error) lines.push(`  error: ${session.error}`);
  if (session.repositories.length > 0) {
    lines.push(`  repositories: ${session.repositories.map((repository) => repository.alias).join(", ")}`);
  }
  return { exitCode: 0, stdout: lines.join("\n") };
}

function requireSession(sessions: SessionSnapshot[], id: string): SessionSnapshot {
  const session = sessions.find((candidate) => candidate.id === id);
  if (session) return session;
  throw new PluginCliError(`Session ${id} was not found`, {
    code: "session_not_found",
    hint: "Run `bb workspaces sessions` to see session ids.",
  });
}

/** Filters workspace repositories by --project values (alias, project id or project name). */
async function resolveSessionRepositories(
  data: WorkspacesCliData,
  workspace: Workspace,
  values: string[] | undefined,
): Promise<Workspace["repositories"][number][]> {
  if (values === undefined || values.length === 0) return workspace.repositories;
  const projects = await data.listProjects();
  // Workspace intersects the draft type, so repositories is an array intersection;
  // bind it once to keep element inference on the hydrated shape.
  const repositories: WorkspaceRepository[] = workspace.repositories;
  const members = new Map<string, WorkspaceRepository>(
    repositories.map((repository): [string, WorkspaceRepository] => [repository.projectId, repository]),
  );
  const selected = new Map<string, Workspace["repositories"][number]>();
  for (const value of values) {
    let projectId: string | null = members.has(value) ? value : null;
    if (projectId === null) {
      const matches = projects.filter((project) => project.name === value && members.has(project.id));
      if (matches.length > 1) {
        throw new PluginCliError(`BB project name "${value}" is ambiguous`, {
          code: "project_not_found",
          hint: `Use a project id instead: ${matches.map((project) => `${project.name} = ${project.id}`).join(", ")}.`,
        });
      }
      if (matches.length === 1) projectId = matches[0]!.id;
    }
    if (projectId === null || !members.has(projectId)) {
      throw new PluginCliError(`Project "${value}" is not a repository of workspace ${workspace.id}`, {
        code: "invalid_value",
        hint: repositories.length === 0
          ? "The workspace has no repositories; add repositories in the Workspaces UI (or recreate the workspace with bb workspaces create --project)"
          : `Workspace repositories: ${repositories.map((repository) => repository.alias).join(", ")}.`,
      });
    }
    selected.set(projectId, members.get(projectId)!);
  }
  return [...selected.values()];
}

/** Defaults to the single host that has a source for every selected repository. */
async function resolveSessionHost(
  data: WorkspacesCliData,
  repositories: Array<{ projectId: string }>,
  hostOption: string | undefined,
): Promise<string> {
  if (hostOption !== undefined) return hostOption;
  const projects = await data.listProjects();
  let eligible: string[] | null = null;
  for (const repository of repositories) {
    const project = projects.find((candidate) => candidate.id === repository.projectId);
    const hosts = new Set((project?.sources ?? []).map((source) => source.hostId));
    eligible = eligible === null ? [...hosts] : eligible.filter((host) => hosts.has(host));
  }
  if (eligible === null || eligible.length === 0) {
    throw new PluginCliError("No host has a source for every selected repository", {
      code: "invalid_value",
      hint: "Pass --host <host-id> explicitly.",
    });
  }
  if (eligible.length > 1) {
    throw new PluginCliError(`Multiple hosts have sources for the selected repositories: ${eligible.join(", ")}`, {
      code: "invalid_value",
      hint: "Pass --host <host-id> to choose one.",
    });
  }
  return eligible[0]!;
}

/** Builds the `bb workspaces` CLI registration for the plugin factory. */
export function buildWorkspacesCli(data: WorkspacesCliData): PluginCliRegistration {
  return defineCli({
    name: "workspaces",
    summary: "Manage multi-repository workspaces and sessions",
    description: "Workspaces group BB projects into shared multi-repository workspaces with agent instructions. The workspace directory root is the Workspaces directory setting.",
    root: cliCommand({
      summary: "Show help",
      run: ({ help }) => ({ exitCode: 0, stdout: help }),
    }),
    commands: {
      list: cliCommand({
        summary: "List workspaces",
        options: { json: jsonOption },
        run({ options }) {
          const workspaces = data.listWorkspaces();
          if (options.json) return { exitCode: 0, stdout: JSON.stringify(workspaces, null, 2) };
          if (workspaces.length === 0) return { exitCode: 0, stdout: "No workspaces." };
          const sessions = data.listSessionSnapshots();
          return {
            exitCode: 0,
            stdout: workspaces.map((workspace) => formatWorkspaceRow(workspace, countSessions(sessions, workspace.id))).join("\n"),
          };
        },
      }),
      show: cliCommand({
        summary: "Show one workspace",
        positionals: [workspaceIdPositional],
        options: { json: jsonOption },
        run({ options, positionals }) {
          const workspace = requireWorkspace(data, positionals["workspace-id"]);
          if (options.json) return { exitCode: 0, stdout: JSON.stringify(workspace, null, 2) };
          const sessionCount = countSessions(data.listSessionSnapshots(), workspace.id);
          const lines = [`${workspace.name}  ${workspace.id}`];
          for (const repository of workspace.repositories) lines.push(`  ${repository.alias}: ${repository.projectId}`);
          if (workspace.repositories.length === 0) lines.push("  (no repositories)");
          if (workspace.description.trim() !== "") lines.push(`  ${truncate(workspace.description, 200)}`);
          const path = workspacePath(workspace);
          if (path !== null) lines.push(`  directory: ${path}`);
          lines.push(`  ${formatWorkspaceState(workspace, sessionCount)}`);
          return { exitCode: 0, stdout: lines.join("\n") };
        },
      }),
      sessions: cliCommand({
        summary: "List workspace sessions",
        options: {
          workspace: { type: "string", description: "Only sessions of this workspace id" },
          state: { type: "string", description: `Only sessions in this state (${SESSION_STATES.join(", ")})` },
          json: jsonOption,
        },
        async run({ options }) {
          const workspaceFilter = options.workspace === undefined ? null : requireWorkspace(data, options.workspace).id;
          const stateFilter = options.state === undefined ? null : String(options.state);
          if (stateFilter !== null && !(SESSION_STATES as readonly string[]).includes(stateFilter)) {
            throw new PluginCliError(`Unknown session state "${stateFilter}"`, {
              code: "invalid_value",
              hint: `Valid states: ${SESSION_STATES.join(", ")}.`,
            });
          }
          const sessions = (await data.listSessions()).filter((session) =>
            (workspaceFilter === null || session.workspaceId === workspaceFilter)
            && (stateFilter === null || session.state === stateFilter));
          if (options.json) return { exitCode: 0, stdout: JSON.stringify(sessions, null, 2) };
          if (sessions.length === 0) return { exitCode: 0, stdout: "No sessions." };
          return { exitCode: 0, stdout: sessions.map(formatSessionRow).join("\n") };
        },
      }),
      create: cliCommand({
        summary: "Create a workspace",
        positionals: [{ name: "name", description: "Workspace name (1-80 characters)", required: true }],
        options: {
          project: { type: "string", repeatable: true, description: "BB project name or id to include; repeat for several. Omit for an empty workspace" },
          description: { type: "string", description: "Workspace description" },
          instructions: { type: "string", description: "Agent instructions for sessions in this workspace" },
          icon: { type: "string", description: "Workspace icon name" },
          json: jsonOption,
        },
        async run({ options, positionals }) {
          const name = positionals.name.trim();
          if (name === "" || name.length > 80) {
            throw new PluginCliError("Workspace name must be 1-80 characters", { code: "invalid_value" });
          }
          const projects = await data.listProjects();
          const repositories = await resolveRepositories(options.project ?? [], projects);
          const workspace = await runMutation(() => data.createWorkspace({
            name,
            description: options.description ?? "",
            instructions: options.instructions ?? "",
            ...(options.icon === undefined ? {} : { icon: options.icon }),
            repositories,
          }));
          return workspaceResult(workspace, options.json, "Created");
        },
      }),
      update: cliCommand({
        summary: "Update a workspace",
        positionals: [workspaceIdPositional],
        options: {
          name: { type: "string", description: "New name" },
          description: { type: "string", description: "New description" },
          instructions: { type: "string", description: "New agent instructions" },
          icon: { type: "string", description: "New icon name" },
          json: jsonOption,
        },
        async run({ options, positionals }) {
          const workspace = requireWorkspace(data, positionals["workspace-id"]);
          const provided = [options.name, options.description, options.instructions, options.icon];
          if (provided.every((value) => value === undefined)) {
            throw new PluginCliError("Nothing to update: pass --name, --description, --instructions or --icon", { code: "missing_required" });
          }
          const updated = await runMutation(() => data.updateWorkspace(workspace.id, workspace.revision, {
            name: options.name ?? workspace.name,
            description: options.description ?? workspace.description,
            instructions: options.instructions ?? workspace.instructions,
            ...(options.icon === undefined ? {} : { icon: options.icon }),
            repositories: workspace.repositories.map(({ projectId, alias }) => ({ projectId, alias })),
          }));
          return workspaceResult(updated, options.json, "Updated");
        },
      }),
      pin: cliCommand({
        summary: "Pin a workspace to the top of the sidebar",
        positionals: [workspaceIdPositional],
        options: { json: jsonOption },
        async run({ options, positionals }) {
          const workspace = requireWorkspace(data, positionals["workspace-id"]);
          const pinned = await runMutation(() => data.setPinned(workspace.id, workspace.revision, true));
          return workspaceResult(pinned, options.json, "Pinned");
        },
      }),
      unpin: cliCommand({
        summary: "Unpin a workspace",
        positionals: [workspaceIdPositional],
        options: { json: jsonOption },
        async run({ options, positionals }) {
          const workspace = requireWorkspace(data, positionals["workspace-id"]);
          const unpinned = await runMutation(() => data.setPinned(workspace.id, workspace.revision, false));
          return workspaceResult(unpinned, options.json, "Unpinned");
        },
      }),
      archive: cliCommand({
        summary: "Archive a workspace",
        positionals: [workspaceIdPositional],
        options: { json: jsonOption },
        async run({ options, positionals }) {
          const workspace = requireWorkspace(data, positionals["workspace-id"]);
          const archived = await runMutation(() => data.setArchived(workspace.id, workspace.revision, true));
          return workspaceResult(archived, options.json, "Archived");
        },
      }),
      unarchive: cliCommand({
        summary: "Restore an archived workspace",
        positionals: [workspaceIdPositional],
        options: { json: jsonOption },
        async run({ options, positionals }) {
          const workspace = requireWorkspace(data, positionals["workspace-id"]);
          const restored = await runMutation(() => data.setArchived(workspace.id, workspace.revision, false));
          return workspaceResult(restored, options.json, "Unarchived");
        },
      }),
      remove: cliCommand({
        summary: "Remove a workspace",
        positionals: [workspaceIdPositional],
        options: {
          yes: { type: "boolean", description: "Confirm removal" },
          json: jsonOption,
        },
        async run({ options, positionals }) {
          if (options.yes !== true) {
            throw new PluginCliError("Refusing to remove a workspace without --yes", {
              code: "missing_required",
              hint: "Pass --yes to confirm: bb workspaces remove <workspace-id> --yes",
            });
          }
          const workspace = requireWorkspace(data, positionals["workspace-id"]);
          await runMutation(() => data.removeWorkspace(workspace.id, workspace.revision));
          if (options.json) return { exitCode: 0, stdout: JSON.stringify({ removed: true, id: workspace.id }, null, 2) };
          return { exitCode: 0, stdout: `Removed ${workspace.name} (${workspace.id}).` };
        },
      }),
      "session show": cliCommand({
        summary: "Show one session",
        positionals: [sessionIdPositional],
        options: { json: jsonOption },
        async run({ options, positionals }) {
          const session = requireSession(await data.listSessions(), positionals["session-id"]);
          if (options.json) return { exitCode: 0, stdout: JSON.stringify(session, null, 2) };
          const lines = [`${session.name ?? "Unnamed session"}  ${session.id}`];
          lines.push(`  workspace: ${session.workspaceName} (${session.workspaceId ?? "-"})`);
          lines.push(`  state: ${session.state}`);
          if (session.hostId) lines.push(`  host: ${session.hostId}`);
          if (session.rootPath) lines.push(`  root: ${session.rootPath}`);
          if (session.threadId) lines.push(`  thread: ${session.threadId}`);
          if (session.error) lines.push(`  error: ${truncate(session.error, 300)}`);
          for (const repository of session.repositories) {
            const detail = repository.worktreePath ? `${repository.alias} \u2192 ${repository.worktreePath}` : repository.alias;
            lines.push(`  ${detail} (${repository.projectId})`);
          }
          if (session.repositories.length === 0) lines.push("  (no repositories)");
          return { exitCode: 0, stdout: lines.join("\n") };
        },
      }),
      "session start": cliCommand({
        summary: "Start a session for a workspace",
        description: "Prepares worktrees on the chosen host and spawns a thread. Defaults to every workspace repository and to the single host that has sources for all of them.",
        positionals: [workspaceIdPositional],
        options: {
          prompt: { type: "string", description: "Initial prompt for the session (required)" },
          name: { type: "string", description: "Session name (defaults to the first prompt line)" },
          project: { type: "string", repeatable: true, description: "Workspace repository (alias or project id/name) to include; repeat for several. Defaults to all" },
          host: { type: "string", description: "Host id to prepare worktrees on (defaults to the only eligible host)" },
          json: jsonOption,
        },
        async run({ options, positionals }) {
          const workspace = requireWorkspace(data, positionals["workspace-id"]);
          const repositories = await resolveSessionRepositories(data, workspace, options.project);
          if (repositories.length === 0) {
            throw new PluginCliError("A session needs at least one repository", {
              code: "invalid_value",
              hint: `Add repositories first: bb workspaces update ${workspace.id} --project <name>`,
            });
          }
          const prompt = options.prompt;
          if (prompt === undefined || prompt.trim() === "") {
            throw new PluginCliError("session start requires --prompt", {
              code: "missing_required",
              hint: 'bb workspaces session start <workspace-id> --prompt "..."',
            });
          }
          const hostId = await resolveSessionHost(data, repositories, options.host);
          const session = await runMutation(() => data.startSession({
            workspaceId: workspace.id,
            expectedRevision: workspace.revision,
            hostId,
            projectIds: repositories.map((repository) => repository.projectId),
            prompt,
            ...(options.name === undefined ? {} : { name: options.name }),
            requestKey: randomUUID(),
          }));
          if (session.state === "failed") {
            return {
              exitCode: 1,
              stdout: sessionResult(session, options.json, "Started").stdout!,
              stderr: `Session ${session.id} failed to start: ${session.error ?? "unknown error"}`,
            };
          }
          return sessionResult(session, options.json, "Started");
        },
      }),
      "session rename": cliCommand({
        summary: "Rename a session and its thread title",
        positionals: [
          sessionIdPositional,
          { name: "name", description: "New session name (1-80 characters)", required: true },
        ],
        options: { json: jsonOption },
        async run({ options, positionals }) {
          const name = positionals.name.trim();
          if (name === "" || name.length > 80) {
            throw new PluginCliError("Session name must be 1-80 characters", { code: "invalid_value" });
          }
          const { session, threadTitleUpdated } = await runMutation(() => data.renameSession(positionals["session-id"], name));
          if (options.json) return { exitCode: 0, stdout: JSON.stringify({ session, threadTitleUpdated }, null, 2) };
          const note = session.threadId === null ? "" : threadTitleUpdated ? " (thread title updated)" : " (thread title not updated)";
          return { exitCode: 0, stdout: `Renamed ${session.id} to "${name}"${note}.` };
        },
      }),
      "session archive": cliCommand({
        summary: "Archive a session",
        positionals: [sessionIdPositional],
        options: { json: jsonOption },
        async run({ options, positionals }) {
          const session = await runMutation(() => data.archiveSession(positionals["session-id"]));
          return sessionResult(session, options.json, "Archived");
        },
      }),
      "session cleanup": cliCommand({
        summary: "Clean up an archived session's worktrees",
        positionals: [sessionIdPositional],
        options: { json: jsonOption },
        async run({ options, positionals }) {
          const session = await runMutation(() => data.cleanupSession(positionals["session-id"]));
          return sessionResult(session, options.json, "Cleaned");
        },
      }),
      "repo status": cliCommand({
        summary: "Show git status of one session repository worktree",
        positionals: [
          sessionIdPositional,
          { name: "project", description: "Project id of the repository", required: true },
        ],
        options: { json: jsonOption },
        async run({ options, positionals }) {
          const status = await runMutation(() => data.repositoryStatus(positionals["session-id"], positionals.project));
          if (options.json) return { exitCode: 0, stdout: JSON.stringify(status, null, 2) };
          const lines = [`Repository ${positionals.project} in session ${positionals["session-id"]}`];
          lines.push(`  head: ${status.head}  (${status.clean ? "clean" : "dirty"}, ${status.aheadOfBase ? "ahead of base" : "at base"})`);
          if (status.changedFiles.length === 0) {
            lines.push("  changed files: none");
          } else {
            lines.push(`  changed files (${status.changedFiles.length}):`);
            for (const file of status.changedFiles) lines.push(`    ${file.status}  ${file.path}`);
          }
          return { exitCode: 0, stdout: lines.join("\n") };
        },
      }),
    },
  });
}