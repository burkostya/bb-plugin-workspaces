import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFakePluginHost as fakePluginHost } from "@get-bb/plugin-sdk/testing";
import plugin from "../server";
import { buildWorkspacesCli, type WorkspacesCliData } from "../src/cli-commands";
import type { SessionSnapshot, Workspace } from "../src/contracts";

let directory: string;
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), "bb-workspaces-cli-")); });
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const projects = [
  {
    id: "proj_auth",
    kind: "standard" as const,
    name: "identity-service",
    gitRemoteUrl: "https://example.invalid/identity.git",
    createdAt: 1,
    updatedAt: 1,
    sources: [{
      id: "src_auth",
      projectId: "proj_auth",
      type: "local_path" as const,
      hostId: "host_local",
      path: "/repos/identity",
      isDefault: true,
      createdAt: 1,
      updatedAt: 1,
    }],
  },
  {
    id: "proj_gateway",
    kind: "standard" as const,
    name: "api-gateway",
    gitRemoteUrl: "https://example.invalid/gateway.git",
    createdAt: 1,
    updatedAt: 1,
    sources: [{
      id: "src_gateway",
      projectId: "proj_gateway",
      type: "local_path" as const,
      hostId: "host_local",
      path: "/repos/gateway",
      isDefault: true,
      createdAt: 1,
      updatedAt: 1,
    }],
  },
];

function createFakePluginHost(options: NonNullable<Parameters<typeof fakePluginHost>[0]>) {
  const dataDir = join(directory, "bb-data");
  mkdirSync(dataDir, { recursive: true });
  return fakePluginHost({
    ...options,
    dataDir,
    settings: { workspacesDirectory: join(directory, "workspaces"), ...options.settings },
  });
}

async function createFixture() {
  const { bb, harness } = createFakePluginHost({
    pluginId: "workspaces",
    sdk: { projects: { list: async () => projects, create: async () => { throw new Error("unexpected project create"); } } },
    experimental_hostEntry: true,
  });
  await plugin(bb);
  return harness;
}

type Harness = Awaited<ReturnType<typeof createFixture>>;

async function createWorkspace(harness: Harness, name: string, projectIds: string[]) {
  const workspace = await harness.behavior.callRpc("workspace_create", {
    name, description: "", instructions: "",
    repositories: projectIds.map((projectId) => ({ projectId, alias: projectId.replace("proj_", "") })),
  }) as { id: string; revision: number };
  return workspace;
}

describe("bb workspaces cli", () => {
  it("reports an empty store in both output modes", async () => {
    const harness = await createFixture();
    const human = await harness.behavior.runCli(["list"]);
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toBe("No workspaces.");
    const json = await harness.behavior.runCli(["list", "--json"]);
    expect(json.exitCode).toBe(0);
    expect(JSON.parse(json.stdout)).toEqual([]);
    const sessions = await harness.behavior.runCli(["sessions"]);
    expect(sessions.stdout).toBe("No sessions.");
  });

  it("lists workspaces with counts, markers and directory", async () => {
    const harness = await createFixture();
    const first = await createWorkspace(harness, "Authentication", ["proj_auth"]);
    const second = await createWorkspace(harness, "Gateway", ["proj_auth", "proj_gateway"]);
    await harness.behavior.callRpc("workspace_set_pinned", { id: first.id, expectedRevision: first.revision, pinned: true });

    const human = await harness.behavior.runCli(["list"]);
    expect(human.exitCode).toBe(0);
    // Pinned workspaces sort first (sidebar order).
    const lines = human.stdout.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(first.id);
    expect(lines[0]).toContain("Authentication");
    expect(lines[0]).toContain("(1 repos)");
    expect(lines[0]).toContain("[pinned]");
    expect(lines[0]).toContain(join(directory, "workspaces", first.id));
    expect(lines[1]).toContain("Gateway");
    expect(lines[1]).toContain("(2 repos)");
    expect(lines[1]).not.toContain("[pinned]");

    const json = await harness.behavior.runCli(["list", "--json"]);
    const rows = JSON.parse(json.stdout) as Array<{ id: string; directoryPath: string | null }>;
    expect(rows.map((row) => row.id).sort()).toEqual([first.id, second.id].sort());
    expect(rows.every((row) => typeof row.directoryPath === "string")).toBe(true);
  });

  it("shows one workspace with its repositories and state", async () => {
    const harness = await createFixture();
    const workspace = await createWorkspace(harness, "Authentication", ["proj_auth", "proj_gateway"]);
    const human = await harness.behavior.runCli(["show", workspace.id]);
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("Authentication");
    expect(human.stdout).toContain(workspace.id);
    expect(human.stdout).toContain("auth: proj_auth");
    expect(human.stdout).toContain("gateway: proj_gateway");
    expect(human.stdout).toContain(`directory: ${join(directory, "workspaces", workspace.id)}`);
    expect(human.stdout).toContain("revision 1 · unpinned · 0 sessions");

    const json = await harness.behavior.runCli(["show", workspace.id, "--json"]);
    expect(JSON.parse(json.stdout)).toMatchObject({ id: workspace.id, name: "Authentication" });
  });

  it("fails show for an unknown workspace with a typed error and a hint", async () => {
    const harness = await createFixture();
    const human = await harness.behavior.runCli(["show", "ws_missing"]);
    expect(human.exitCode).toBe(1);
    expect(human.stderr).toContain("Workspace ws_missing was not found");

    const json = await harness.behavior.runCli(["show", "ws_missing", "--json"]);
    expect(json.exitCode).toBe(1);
    expect(JSON.parse(json.stdout)).toMatchObject({
      ok: false,
      error: { code: "workspace_not_found", message: "Workspace ws_missing was not found" },
    });
    expect(json.stdout).toContain("bb workspaces list");
  });

  it("requires the workspace id positional", async () => {
    const harness = await createFixture();
    const result = await harness.behavior.runCli(["show"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("missing required arguments: <workspace-id>");
  });

  it("renders help at every level and on a bare invocation", async () => {
    const harness = await createFixture();
    const bare = await harness.behavior.runCli([]);
    expect(bare.exitCode).toBe(0);
    expect(bare.stdout).toContain("bb workspaces");
    for (const command of ["list", "show", "sessions", "create", "update", "pin", "unpin", "archive", "unarchive", "remove", "session", "repo"]) {
      expect(bare.stdout).toContain(command);
    }

    for (const argv of [
      ["--help"], ["help"], ["list", "--help"], ["show", "--help"], ["sessions", "--help"], ["create", "--help"], ["remove", "--help"],
      ["session", "--help"], ["session", "start", "--help"], ["repo", "status", "--help"], ["help", "session"], ["help", "repo"],
    ]) {
      const result = await harness.behavior.runCli(argv);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("Usage:");
    }
    const listHelp = await harness.behavior.runCli(["list", "--help"]);
    expect(listHelp.stdout).toContain("--json");
    const createHelp = await harness.behavior.runCli(["create", "--help"]);
    expect(createHelp.stdout).toContain("--project");
    const startHelp = await harness.behavior.runCli(["session", "start", "--help"]);
    expect(startHelp.stdout).toContain("--prompt");
    expect(startHelp.stdout).toContain("--host");
    const groupHelp = await harness.behavior.runCli(["session", "--help"]);
    expect(groupHelp.stdout).toContain("bb workspaces session show");
    expect(groupHelp.stdout).toContain("bb workspaces session cleanup");
  });

  it("suggests commands for typos and rejects unknown options", async () => {
    const harness = await createFixture();
    const typo = await harness.behavior.runCli(["lst"]);
    expect(typo.exitCode).toBe(1);
    expect(typo.stderr).toContain("list");

    const unknownOption = await harness.behavior.runCli(["list", "--verbose"]);
    expect(unknownOption.exitCode).toBe(1);
    expect(unknownOption.stderr).toContain("--verbose");
  });
});

describe("bb workspaces cli management", () => {
  it("creates an empty workspace by default", async () => {
    const harness = await createFixture();
    const created = await harness.behavior.runCli(["create", "Empty"]);
    expect(created.exitCode).toBe(0);
    expect(created.stdout).toContain("Created Empty (ws_");
    expect(created.stdout).toContain("(empty workspace)");
    expect(created.stdout).toContain(`directory: ${join(directory, "workspaces")}`);

    const list = await harness.behavior.runCli(["list", "--json"]);
    const rows = JSON.parse(list.stdout) as Array<{ name: string; repositories: unknown[] }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Empty");
    expect(rows[0]!.repositories).toEqual([]);
  });

  it("creates a workspace from projects resolved by id or name", async () => {
    const harness = await createFixture();
    const byId = await harness.behavior.runCli(["create", "Auth", "--project", "proj_auth", "--json"]);
    expect(JSON.parse(byId.stdout).repositories).toEqual([{ projectId: "proj_auth", alias: "identity-service", ordinal: 0 }]);

    const byName = await harness.behavior.runCli(["create", "Both", "--project", "identity-service", "--project", "api-gateway", "--json"]);
    const repositories = JSON.parse(byName.stdout).repositories as Array<{ projectId: string; alias: string }>;
    expect(repositories.map((repository) => repository.projectId)).toEqual(["proj_auth", "proj_gateway"]);
    expect(repositories.map((repository) => repository.alias)).toEqual(["identity-service", "api-gateway"]);

    const deduped = await harness.behavior.runCli(["create", "Dedupe", "--project", "proj_auth", "--project", "proj_auth", "--json"]);
    expect((JSON.parse(deduped.stdout).repositories as unknown[])).toHaveLength(1);
  });

  it("rejects unknown projects with a hint listing available names", async () => {
    const harness = await createFixture();
    const result = await harness.behavior.runCli(["create", "Bad", "--project", "nope"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('BB project "nope" was not found');
    expect(result.stderr).toContain("identity-service, api-gateway");
  });

  it("rejects empty and overlong names", async () => {
    const harness = await createFixture();
    const empty = await harness.behavior.runCli(["create", "   "]);
    expect(empty.exitCode).toBe(1);
    expect(empty.stderr).toContain("1-80 characters");
    const overlong = await harness.behavior.runCli(["create", "x".repeat(81)]);
    expect(overlong.exitCode).toBe(1);
    expect(overlong.stderr).toContain("1-80 characters");
  });

  it("updates scalar fields, keeps repositories and bumps the revision", async () => {
    const harness = await createFixture();
    const workspace = await createWorkspace(harness, "Authentication", ["proj_auth"]);
    const updated = await harness.behavior.runCli(["update", workspace.id, "--name", "Renamed", "--description", "New description", "--json"]);
    const row = JSON.parse(updated.stdout) as { name: string; description: string; revision: number; repositories: Array<{ projectId: string }> };
    expect(row.name).toBe("Renamed");
    expect(row.description).toBe("New description");
    expect(row.revision).toBe(2);
    expect(row.repositories.map((repository) => repository.projectId)).toEqual(["proj_auth"]);

    const nothing = await harness.behavior.runCli(["update", workspace.id]);
    expect(nothing.exitCode).toBe(1);
    expect(nothing.stderr).toContain("Nothing to update");
  });

  it("pins, unpins, archives and unarchives", async () => {
    const harness = await createFixture();
    const workspace = await createWorkspace(harness, "Authentication", ["proj_auth"]);
    const pin = await harness.behavior.runCli(["pin", workspace.id, "--json"]);
    expect((JSON.parse(pin.stdout) as { pinned: boolean; revision: number }).pinned).toBe(true);

    const listed = await harness.behavior.runCli(["list"]);
    expect(listed.stdout).toContain("[pinned]");

    const unpin = await harness.behavior.runCli(["unpin", workspace.id, "--json"]);
    expect((JSON.parse(unpin.stdout) as { pinned: boolean }).pinned).toBe(false);

    const archive = await harness.behavior.runCli(["archive", workspace.id, "--json"]);
    expect((JSON.parse(archive.stdout) as { archivedAt: number | null }).archivedAt).not.toBeNull();
    // Archived workspaces stay visible in the CLI list.
    expect((await harness.behavior.runCli(["list"])).stdout).toContain("[archived]");

    const unarchive = await harness.behavior.runCli(["unarchive", workspace.id, "--json"]);
    expect((JSON.parse(unarchive.stdout) as { archivedAt: number | null }).archivedAt).toBeNull();
    expect((await harness.behavior.runCli(["list"])).stdout).not.toContain("[archived]");
  });

  it("requires --yes for remove and deletes the workspace", async () => {
    const harness = await createFixture();
    const workspace = await createWorkspace(harness, "Authentication", ["proj_auth"]);

    const refused = await harness.behavior.runCli(["remove", workspace.id]);
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain("Refusing to remove");
    expect(refused.stderr).toContain("--yes");

    const removed = await harness.behavior.runCli(["remove", workspace.id, "--yes"]);
    expect(removed.exitCode).toBe(0);
    expect(removed.stdout).toContain(`Removed Authentication (${workspace.id})`);
    expect((await harness.behavior.runCli(["list"])).stdout).toBe("No workspaces.");

    const missing = await harness.behavior.runCli(["remove", workspace.id, "--yes"]);
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain("was not found");
  });
});

function stubWorkspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: "ws_stub", name: "Stub", icon: "", description: "", instructions: "",
    directoryPath: null, revision: 3, pinned: false, archivedAt: null,
    createdAt: 1, updatedAt: 1,
    repositories: [{ projectId: "proj_auth", alias: "auth", ordinal: 0 }],
    ...overrides,
  };
}

function stubData(overrides: Partial<WorkspacesCliData> = {}): WorkspacesCliData {
  return {
    listWorkspaces: () => [],
    getWorkspace: () => stubWorkspace(),
    listSessions: async () => [],
    listSessionSnapshots: () => [],
    listProjects: async () => [{ id: "proj_auth", name: "identity-service", sources: [{ hostId: "host_local", isDefault: true }] }],
    createWorkspace: async () => { throw new Error("unexpected create"); },
    updateWorkspace: async () => { throw new Error("unexpected update"); },
    setPinned: async () => { throw new Error("unexpected pin"); },
    setArchived: async () => { throw new Error("unexpected archive"); },
    removeWorkspace: async () => { throw new Error("unexpected remove"); },
    startSession: async () => { throw new Error("unexpected start"); },
    renameSession: async () => { throw new Error("unexpected rename"); },
    archiveSession: async () => { throw new Error("unexpected archive session"); },
    cleanupSession: async () => { throw new Error("unexpected cleanup"); },
    repositoryStatus: async () => { throw new Error("unexpected status"); },
    ...overrides,
  };
}

describe("buildWorkspacesCli error handling", () => {
  it("surfaces stale revisions as revision_conflict with a re-run hint", async () => {
    const registration = buildWorkspacesCli(stubData({
      updateWorkspace: async () => { throw new Error("Workspace revision is stale or the workspace no longer exists"); },
    }));
    const result = await registration.run(["update", "ws_stub", "--name", "New", "--json"], {});
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout!)).toMatchObject({
      ok: false,
      error: { code: "revision_conflict", hint: expect.stringContaining("re-run") },
    });
    expect(result.stderr).toContain("stale");
  });

  it("keeps unexpected mutation errors unbranded so the host can log them", async () => {
    const registration = buildWorkspacesCli(stubData({
      setPinned: async () => { throw new Error("database is locked"); },
    }));
    await expect(registration.run(["pin", "ws_stub"], {})).rejects.toThrow("database is locked");
  });

  it("reports ambiguous project values with the matching ids", async () => {
    const registration = buildWorkspacesCli(stubData({
      listProjects: async () => [
        { id: "proj_a", name: "shared", sources: [] },
        { id: "proj_b", name: "shared", sources: [] },
      ],
    }));
    const result = await registration.run(["create", "X", "--project", "shared"], {});
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("ambiguous");
    expect(result.stderr).toContain("proj_a");
    expect(result.stderr).toContain("proj_b");
  });
});

describe("buildWorkspacesCli session commands", () => {
  function stubSession(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
    return {
      id: "session_stub", name: "Stub session", workspaceId: "ws_stub", workspaceName: "Stub",
      workspaceRevision: 3, instructions: "", repositories: [], initialRepositories: [],
      expansionPolicy: "ask", expansions: [], manifestRevision: 0,
      state: "active", hostId: "host_local", rootPath: "/tmp/root", ownerProjectId: null,
      threadId: "thr_stub", error: null, createdAt: 1, updatedAt: 1,
      ...overrides,
    } as SessionSnapshot;
  }

  it("filters sessions by workspace and state", async () => {
    const registration = buildWorkspacesCli(stubData({
      listSessions: async () => [
        stubSession({ id: "session_a", workspaceId: "ws_stub", state: "active" }),
        stubSession({ id: "session_b", workspaceId: "ws_other", state: "active" }),
        stubSession({ id: "session_c", workspaceId: "ws_stub", state: "failed" }),
      ],
    }));
    const byWorkspace = await registration.run(["sessions", "--workspace", "ws_stub", "--json"], {});
    expect(JSON.parse(byWorkspace.stdout!).map((session: { id: string }) => session.id)).toEqual(["session_a", "session_c"]);
    const byState = await registration.run(["sessions", "--state", "failed", "--json"], {});
    expect(JSON.parse(byState.stdout!).map((session: { id: string }) => session.id)).toEqual(["session_c"]);
    const combined = await registration.run(["sessions", "--workspace", "ws_stub", "--state", "active", "--json"], {});
    expect(JSON.parse(combined.stdout!).map((session: { id: string }) => session.id)).toEqual(["session_a"]);
  });

  it("rejects an unknown workspace filter and an invalid state", async () => {
    const registration = buildWorkspacesCli(stubData({
      getWorkspace: () => { throw new Error("Workspace ws_ghost was not found"); },
    }));
    const unknownWorkspace = await registration.run(["sessions", "--workspace", "ws_ghost"], {});
    expect(unknownWorkspace.exitCode).toBe(1);
    expect(unknownWorkspace.stderr).toContain("was not found");
    const badState = await registration.run(["sessions", "--state", "exploded"], {});
    expect(badState.exitCode).toBe(1);
    expect(badState.stderr).toContain("Unknown session state");
    expect(badState.stderr).toContain("draft, preparing, active, failed, archived, cleaned");
  });

  it("shows one session and fails for an unknown id", async () => {
    const registration = buildWorkspacesCli(stubData({
      listSessions: async () => [stubSession()],
    }));
    const shown = await registration.run(["session", "show", "session_stub"], {});
    expect(shown.exitCode).toBe(0);
    expect(shown.stdout).toContain("Stub session");
    expect(shown.stdout).toContain("state: active");
    expect(shown.stdout).toContain("thread: thr_stub");
    const missing = await registration.run(["session", "show", "session_ghost", "--json"], {});
    expect(missing.exitCode).toBe(1);
    expect(JSON.parse(missing.stdout!)).toMatchObject({ ok: false, error: { code: "session_not_found" } });
  });

  it("requires --prompt for session start and validates repository selection", async () => {
    const registration = buildWorkspacesCli(stubData({
      getWorkspace: () => stubWorkspace({ repositories: [{ projectId: "proj_auth", alias: "auth", ordinal: 0 }] }),
    }));
    const noPrompt = await registration.run(["session", "start", "ws_stub"], {});
    expect(noPrompt.exitCode).toBe(1);
    expect(noPrompt.stderr).toContain("requires --prompt");
    const foreignProject = await registration.run(["session", "start", "ws_stub", "--prompt", "go", "--project", "proj_foreign"], {});
    expect(foreignProject.exitCode).toBe(1);
    expect(foreignProject.stderr).toContain("is not a repository of workspace ws_stub");
    expect(foreignProject.stderr).toContain("auth");
  });

  it("resolves the session host from project sources and honours --host", async () => {
    const started: Array<{ hostId: string; projectIds: string[] }> = [];
    const registration = buildWorkspacesCli(stubData({
      getWorkspace: () => stubWorkspace({ repositories: [{ projectId: "proj_auth", alias: "auth", ordinal: 0 }] }),
      listProjects: async () => [{ id: "proj_auth", name: "identity-service", sources: [{ hostId: "host_local", isDefault: true }] }],
      startSession: async (input) => { started.push(input); return stubSession({ state: "active" }); },
    }));
    const auto = await registration.run(["session", "start", "ws_stub", "--prompt", "go"], {});
    expect(auto.exitCode).toBe(0);
    expect(started[0]).toMatchObject({ hostId: "host_local", projectIds: ["proj_auth"] });
    const explicit = await registration.run(["session", "start", "ws_stub", "--prompt", "go", "--host", "host_remote"], {});
    expect(explicit.exitCode).toBe(0);
    expect(started[1]).toMatchObject({ hostId: "host_remote" });
  });

  it("fails when several hosts are eligible and none is", async () => {
    const multiHost = buildWorkspacesCli(stubData({
      getWorkspace: () => stubWorkspace({ repositories: [{ projectId: "proj_auth", alias: "auth", ordinal: 0 }] }),
      listProjects: async () => [{ id: "proj_auth", name: "identity-service", sources: [{ hostId: "host_a", isDefault: true }, { hostId: "host_b", isDefault: false }] }],
    }));
    const ambiguous = await multiHost.run(["session", "start", "ws_stub", "--prompt", "go"], {});
    expect(ambiguous.exitCode).toBe(1);
    expect(ambiguous.stderr).toContain("Multiple hosts");
    const noSource = buildWorkspacesCli(stubData({
      getWorkspace: () => stubWorkspace({ repositories: [{ projectId: "proj_auth", alias: "auth", ordinal: 0 }] }),
      listProjects: async () => [{ id: "proj_auth", name: "identity-service", sources: [] }],
    }));
    const none = await noSource.run(["session", "start", "ws_stub", "--prompt", "go"], {});
    expect(none.exitCode).toBe(1);
    expect(none.stderr).toContain("No host has a source");
  });

  it("reports a failed start without losing the session id", async () => {
    const registration = buildWorkspacesCli(stubData({
      getWorkspace: () => stubWorkspace({ repositories: [{ projectId: "proj_auth", alias: "auth", ordinal: 0 }] }),
      startSession: async () => stubSession({ state: "failed", error: "worktree preparation exploded", threadId: null }),
    }));
    const result = await registration.run(["session", "start", "ws_stub", "--prompt", "go"], {});
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("state: failed");
    expect(result.stderr).toContain("failed to start: worktree preparation exploded");
  });

  it("renames, archives and cleans up sessions with typed state errors", async () => {
    const registration = buildWorkspacesCli(stubData({
      renameSession: async (id, name) => ({ session: stubSession({ id, name }), threadTitleUpdated: true }),
      archiveSession: async () => { throw new Error("A cleaned session cannot be archived again"); },
      cleanupSession: async () => { throw new Error("Archive the session before cleaning up its worktrees"); },
    }));
    const renamed = await registration.run(["session", "rename", "session_stub", "New name"], {});
    expect(renamed.exitCode).toBe(0);
    expect(renamed.stdout).toContain('Renamed session_stub to "New name" (thread title updated)');
    const archived = await registration.run(["session", "archive", "session_stub", "--json"], {});
    expect(archived.exitCode).toBe(1);
    expect(JSON.parse(archived.stdout!)).toMatchObject({ ok: false, error: { code: "invalid_value" } });
    const cleaned = await registration.run(["session", "cleanup", "session_stub"], {});
    expect(cleaned.exitCode).toBe(1);
    expect(cleaned.stderr).toContain("Archive the session before cleaning");
  });

  it("maps a missing session to session_not_found", async () => {
    const registration = buildWorkspacesCli(stubData({
      archiveSession: async () => { throw new Error("Session session_ghost was not found"); },
    }));
    const result = await registration.run(["session", "archive", "session_ghost", "--json"], {});
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout!)).toMatchObject({ ok: false, error: { code: "session_not_found" } });
  });

  it("renders repository status", async () => {
    const registration = buildWorkspacesCli(stubData({
      repositoryStatus: async () => ({
        clean: false, head: "abc1234", aheadOfBase: true,
        changedFiles: [{ path: "src/index.ts", status: "modified" }, { path: "NEW.md", status: "untracked" }],
      }),
    }));
    const human = await registration.run(["repo", "status", "session_stub", "proj_auth"], {});
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("head: abc1234  (dirty, ahead of base)");
    expect(human.stdout).toContain("modified  src/index.ts");
    expect(human.stdout).toContain("untracked  NEW.md");
    const json = await registration.run(["repo", "status", "session_stub", "proj_auth", "--json"], {});
    expect(JSON.parse(json.stdout!)).toMatchObject({ clean: false, aheadOfBase: true });
  });
});