import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import type { Workspace } from "./contracts";

export const DEFAULT_WORKSPACES_DIRECTORY = "~/bb-workspaces";
const OWNER = "bb-plugin-workspaces";
const MARKER = ".bb-workspace.json";

export const workspaceDirectorySchema = z.string().trim().min(1).max(4096).refine(
  (path) => !path.includes("\0") && (isAbsolute(path) || path.startsWith("~/")),
  "Use an absolute directory path or a path starting with ~/",
);

export const workspaceLocationSchema = z.object({
  workspaceId: z.string().regex(/^ws_[a-f0-9]{12}$/),
  directory: workspaceDirectorySchema,
}).strict();

export type WorkspaceLocation = z.infer<typeof workspaceLocationSchema>;

function isWithin(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return path === "" || (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`));
}

function realpathForCreation(path: string): string {
  const missing: string[] = [];
  for (let ancestor = path; ; ancestor = dirname(ancestor)) {
    try {
      return join(realpathSync(ancestor), ...missing);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dirname(ancestor) === ancestor) throw error;
      missing.unshift(basename(ancestor));
    }
  }
}

function resolveStorageDirectory(directory: string): string {
  return directory.startsWith("~/") ? resolve(homedir(), `./${directory.slice(2)}`) : resolve(directory);
}

/** Display the bound path without touching the filesystem. Use workspaceDataRoot for file operations. */
export function workspaceDisplayPath({ directory, workspaceId }: WorkspaceLocation): string {
  return join(resolveStorageDirectory(directory), workspaceId);
}

/** Resolve a root on this machine. Only a workspace with a matching ownership marker can be reused. */
export function workspaceDataRoot(location: WorkspaceLocation, options: { create: boolean; bbDataDir: string }): string {
  const { directory, workspaceId } = workspaceLocationSchema.parse(location);
  const root = resolveStorageDirectory(directory);
  const protectedRoot = realpathSync(options.bbDataDir);
  if (isWithin(options.bbDataDir, root) || isWithin(protectedRoot, root)) {
    throw new Error("Choose a Workspaces directory outside BB's data directory");
  }
  if (options.create) {
    if (isWithin(protectedRoot, realpathForCreation(root))) throw new Error("Choose a Workspaces directory outside BB's data directory");
    mkdirSync(root, { recursive: true, mode: 0o700 });
  }
  const canonicalRoot = realpathSync(root);
  if (isWithin(protectedRoot, canonicalRoot)) throw new Error("Choose a Workspaces directory outside BB's data directory");

  const workspacePath = join(canonicalRoot, workspaceId);
  const marker = join(workspacePath, MARKER);
  if (options.create) {
    let created = false;
    try {
      mkdirSync(workspacePath, { mode: 0o700 });
      created = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    if (created) writeFileSync(marker, `${JSON.stringify({ version: 1, owner: OWNER, workspaceId })}\n`, { flag: "wx", mode: 0o600 });
  }

  if (!lstatSync(workspacePath).isDirectory()) throw new Error(`Not an owned workspace directory: ${workspacePath}`);
  try {
    if (!lstatSync(marker).isFile()) throw new Error("Invalid marker file");
    const data = JSON.parse(readFileSync(marker, "utf8"));
    if (data?.version !== 1 || data.owner !== OWNER || data.workspaceId !== workspaceId) throw new Error("Invalid marker contents");
  } catch {
    throw new Error(`Workspace ownership marker is missing or invalid: ${workspacePath}`);
  }
  return workspacePath;
}

/** Persist a copy of the workspace definition next to its session data, without touching user files. */
export function writeWorkspaceDefinition(workspace: Workspace, directory: string, bbDataDir: string): void {
  const root = workspaceDataRoot({ workspaceId: workspace.id, directory }, { create: true, bbDataDir });
  const temporary = join(root, `.workspace.${randomUUID()}.tmp`);
  let written = false;
  try {
    const { directoryPath: _directoryPath, ...definition } = workspace;
    writeFileSync(temporary, `${JSON.stringify({ version: 1, ...definition }, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    renameSync(temporary, join(root, "workspace.json"));
    written = true;
  } finally {
    if (!written) {
      try { unlinkSync(temporary); } catch { /* Leave the original error intact. */ }
    }
  }
}
