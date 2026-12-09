import { homedir } from "node:os";
import { join } from "node:path";
import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { hostContract } from "./src/host-contract";
import {
  addRepository,
  cleanupSession,
  ensureAnchor,
  prepareSession,
  readRepositoryBases,
  readRepositoryStatus,
  readSessionManifest,
  resolveSessionDataRoot,
} from "./src/worktrees";
import { workspaceDataRoot, type WorkspaceLocation } from "./src/workspace-storage";

// Preserve access to sessions created before directories were assigned per workspace.
const LEGACY_SESSIONS_DATA_ROOT = join(homedir(), ".bb-workspaces");

function sessionDataRoot(input: { sessionId: string; location?: WorkspaceLocation }, bbDataDir: string, create = false): string {
  if (input.location) return workspaceDataRoot(input.location, { create, bbDataDir });
  return resolveSessionDataRoot(bbDataDir, LEGACY_SESSIONS_DATA_ROOT, input.sessionId);
}

export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    prepare_session: (input, context) => prepareSession({
      ...input,
      dataRoot: sessionDataRoot(input, context.experimental_paths.dataDir, true),
    }),
    ensure_anchor: (_input, context) => ensureAnchor(context.experimental_paths.dataDir),
    read_session: (input, context) => readSessionManifest(
      sessionDataRoot(input, context.experimental_paths.dataDir),
      input.sessionId,
    ),
    add_repository: (input, context) => addRepository({
      ...input,
      dataRoot: sessionDataRoot(input, context.experimental_paths.dataDir),
    }),
    cleanup_session: async (input, context) => {
      await cleanupSession({
        ...input,
        dataRoot: sessionDataRoot(input, context.experimental_paths.dataDir),
      });
      return { cleaned: true as const };
    },
    repository_status: ({ worktreePath, baseCommit }) =>
      readRepositoryStatus(worktreePath, baseCommit),
    repository_bases: async (input) => ({ repositories: await readRepositoryBases(input) }),
  },
});
