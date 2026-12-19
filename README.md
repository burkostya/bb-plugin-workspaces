# BB Workspaces

BB Workspaces provides dedicated directories for organizing your work. Add existing BB projects when you want to launch one agent thread across isolated checkouts of their repositories.

![The Workspaces page: a workspace, its repositories, and session history](docs/images/overview.png)

The plugin follows a simple model:

- A **workspace** has its own directory and can group zero or more BB projects. It is not itself a BB project or a checkout and does not modify the projects it groups. Each workspace can carry its own icon, chosen from the full Hugeicons free catalog in the workspace settings dialog; workspaces without a chosen icon use the default `Layers` glyph.
- A **session** keeps its initial selection as immutable historical context, while its active repository scope can expand append-only.
- Every selected repository gets its own Git worktree under one session root.
- New workspace threads are owned by the neutral `Workspace Hub` BB project; no real repository is primary. Thread titles use the workspace and session names, while BB's native icons provide the visual distinction. The thread's unmanaged working directory is the common session root.
- Repository branches survive cleanup. Worktrees are removed only after the session is archived, every working tree is clean, and each checkout is still on its recorded session branch.

## Workspace storage

In **Settings → Installed plugins → Workspaces → Workspaces directory**, pick an absolute directory or a path starting with `~/`. The default is `~/bb-workspaces`. To configure it from the CLI:

```bash
bb plugin config workspaces set workspacesDirectory '~/bb-workspaces'
```

A workspace gets a stable `ws_…` directory automatically when created, even if it has no projects. Creation fails if the directory cannot be set up. The overview shows its path on the BB server. It is not renamed when the workspace's title changes. The directory holds `workspace.json` (a plugin-written copy of the definition, including instructions and membership), and session data under `sessions/session_…/`. Keep user files outside the individual session directories so session cleanup never touches them.

The definition is written on the BB server. Worktrees are created on the machine that runs the session, under the same configured root there; `~/` is resolved separately on each machine. For work on the server machine, all these files are in one directory. BB retains its thread history and the plugin's lifecycle index in its own storage; `workspace.json` is not an import or a standalone backup.

Changing the setting affects new workspaces only. Removing a workspace from the list does not remove its data folder. Pre-existing sessions using the older layout remain there. For an old workspace without a bound directory, the next settings save or new session binds it to the configured directory.

## Sidebar

**Workspaces** is a separate BB navigation destination with its own **workspace → project → threads** sidebar. Pin it from the rail's **More → Customize navigation** if it is hidden. **Home** still shows BB's own thread list; choose chronological organization there for a flat list. Selecting an existing thread opens BB's own chat with the workspace tree still in the sidebar. Returning to **Workspaces** reopens the thread currently selected in Home or Workspaces in this tab — one shared selection across both destinations; the header gear opens management instead. Use **Open full thread** above the chat to switch to the standard BB thread page with its full set of panels.

Projects in multiple workspaces display the same BB threads in each. Personal and unassigned projects remain under **Without a workspace**. Threads launched as multi-repository sessions appear in **Multi-repo sessions** inside their workspace. The `+` in the Workspaces header creates a workspace. Click a workspace name to open its overview or its gear to edit settings; the header gear returns to the Workspaces management page. On desktop, hover or keyboard-focus a row to see its actions. On touch, branch actions are shown directly. The project `+` opens BB's new-thread composer beside the tree with that project selected; sending the first message opens the resulting chat in Workspaces. The tree uses [BB's thread row as its base](components/sidebar/README.md) and follows Home's provider-icon, metadata, and quick-action preferences. Use **… → Customize actions** on a thread to choose up to three quick actions.

Within each project or **Multi-repo sessions** group, visible child threads appear beneath their parent, even if they use different environments. If the parent is filtered out or belongs to a different group, its child stays at the top level of its own group.

## Use it

![Creating a workspace and picking its repositories](docs/images/repository-picker.png)

Open **Workspaces** in BB's navigation and create a workspace. Selecting existing BB projects is optional; you can add or remove them later without affecting the workspace directory or existing sessions. The workspace settings dialog also offers an icon picker: **Choose icon** searches the whole Hugeicons free catalog by name, and **Reset to default** returns the workspace to the `Layers` glyph. The chosen icon appears in the sidebar, the workspace navigator, the workspace header, and session rows. The picker searches hundreds of projects by name or path, filters to selected projects, and supports selecting or clearing visible results while enforcing the 100-repository workspace limit. The workspace navigator searches names, descriptions, and repository aliases; filters active, pinned, and archived workspaces; and progressively renders 50 results at a time. To start a task:

1. Choose at least one repository for this task. If the workspace is empty, add a project in **Workspace settings** first. The first task selects all workspace repositories; later tasks remember the user's last subset. This is the session's initial selection and remains historical context even if the active scope later expands.
2. Optionally enter a session name, then enter the task prompt and select **Start thread**. Without an explicit name, the first non-empty prompt line becomes the session name. Session history shows the name, status, creation time, repository count, and aliases; **Rename** also updates the BB thread title when that thread still exists.

All selected projects must have a source on the same BB host. On the server machine the layout is:

```text
<Workspaces directory>/
  ws_…/
    workspace.json
    sessions/
      session_…/      # thread working directory
        AGENTS.md
        session.json
        repos/
          identity-service/
          api-gateway/
```

![The Repositories panel in a running session](docs/images/session-repositories.png)

The thread's **Repositories** panel reports each checkout independently, including changed files and commits ahead of the session base. Its **Add repository** action offers the workspace repositories missing from this session, plus every other BB project checked out on the session's host. Picking a workspace repository expands the active session only (append-only). Picking any other project enrolls it in the saved workspace first — under the alias shown in the picker — and then checks it out here, so one action covers both.

Every worktree branches from the repository's own default branch (`origin/HEAD`, normally `origin/master`), fetched immediately before the branch is cut. Your source clone is never modified: no pull, no checkout, no stash — only remote-tracking refs are refreshed. Session start and the **Add repository** form both offer a per-repository **Branch from** selector to override that with your current checkout or any other ref; the chosen base is recorded per repository and shown in the Repositories panel. A fetch that fails or times out falls back to the last fetched commit rather than blocking the session.

Agent requests to add a repository default to approval. Choosing auto-approval applies only to that session and only to repositories that are current members of the saved workspace on the session's host; it never changes the workspace default or other sessions.

An initial selection can contain up to 20 repositories. An active session can accumulate up to 1,024 repositories (`MAX_SESSION_REPOSITORIES`); expansion checks this limit before provisioning, and cleanup accepts the same accumulated limit.

Expansion results distinguish ready, already completed by another request, cancelled, failed, and pending recovery. Pending requests retain their identity for retry. Approval and provisioning phases are durable: retry and ordinary session reads inspect the manifest, revalidate current eligibility, and resume approved work with the same operation key. An interrupted approval requires fresh approval; changing the session policy never implicitly approves an earlier waiting request. Ordinary reads cancel abandoned waiting approvals so the agent can submit a new request. Legacy agent requests with no recorded phase also require fresh approval unless their matching completed manifest operation proves success.

Git History support for sessions with multiple repositories comes from a generic companion plugin enhancement. Ordinary single-repository threads retain their existing Git History behavior.

When work is complete, commit or otherwise resolve changes and archive the session. **Remove worktrees** performs a full preflight before deleting anything. Commits remain on the generated branches. If any checkout has uncommitted changes or was switched to another branch, cleanup stops and preserves the whole session for recovery.

## CLI

The `bb workspaces` CLI manages workspaces, sessions, and their repositories from the terminal. Every command accepts `--json`; failures exit non-zero and in JSON mode report a typed error envelope (`workspace_not_found`, `session_not_found`, `project_not_found`, `revision_conflict`, `invalid_value`, `missing_required`).

Inspect:

```bash
bb workspaces list [--json]                        # workspaces with session counts, pinned/archived markers
bb workspaces show <workspace-id> [--json]         # one workspace, its repositories, and its directory
bb workspaces sessions [--json]                    # all sessions
bb workspaces sessions --workspace <id> [--json]   # sessions of one workspace
bb workspaces sessions --state <state> [--json]    # draft|preparing|active|failed|archived|cleaned
```

Manage workspaces:

```bash
bb workspaces create <name> [--project <name-or-id>]... [--description ...] [--instructions ...] [--icon ...]
bb workspaces update <workspace-id> [--name ...] [--description ...] [--instructions ...] [--icon ...]
bb workspaces pin <workspace-id>
bb workspaces unpin <workspace-id>
bb workspaces archive <workspace-id>
bb workspaces unarchive <workspace-id>
bb workspaces remove <workspace-id> --yes
```

`create` without `--project` produces an empty workspace; repositories can be added later in the UI. Project values accept a project name or id; an ambiguous name fails and lists the matching ids. Repository aliases are derived from project names. `remove` deletes the workspace definition and is destructive, so it requires `--yes`. Mutation commands report the updated workspace and its bumped revision; a concurrent edit surfaces as `revision_conflict`.

Manage sessions:

```bash
bb workspaces session show <session-id> [--json]
bb workspaces session start <workspace-id> --prompt <text> [--name ...] [--project <alias|id|name>]... [--host <host-id>]
bb workspaces session rename <session-id> <new-name>
bb workspaces session archive <session-id>
bb workspaces session cleanup <session-id>
```

`session start` prepares one worktree per selected repository on a host that has sources for all of them (pass `--host` when several qualify), then spawns the thread. Without `--project` every repository of the workspace is selected. A failed start keeps the session record with state `failed` and its error, so the session id is never lost. `rename` also updates the thread title when possible. `cleanup` requires the session to be archived first; archive refuses already-cleaned sessions.

Inspect repositories:

```bash
bb workspaces repo status <session-id> <project-id> [--json]
```

Reports the worktree head, cleanliness, commits ahead of the base, and changed files.

## Development

```bash
npm install
npm test
npm run typecheck
bb plugin build
bb plugin install . --yes
```

The implementation uses only the public BB Plugin SDK and includes a public-SDK boundary test. Host-local Git operations live in `host.ts`; plugin state and orchestration live in `server.ts`; UI surfaces live in `app.tsx`.

## Safety and recovery

- The plugin never changes a BB project's configured source.
- Session directories are plugin-owned and collision checked.
- Worktree paths and manifests are validated before cleanup.
- Cleanup never uses `--force` and never deletes the generated branches.
- Launches have an idempotency key, preventing UI retries from creating duplicate threads.
- BB requires a project owner for every thread, so the plugin uses the neutral `Workspace Hub` owner and keeps that implementation detail out of the UI. Real repositories remain peers rather than a primary repository.
- If thread creation fails after checkout preparation, the failed session remains visible with its worktrees intact.
