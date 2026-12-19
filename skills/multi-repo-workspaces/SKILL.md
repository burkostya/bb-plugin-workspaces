---
name: multi-repo-workspaces
description: Work safely inside a BB Workspaces multi-repository session. Use when the current working directory contains a Workspaces session.json or the user asks about the repositories available in a multi-repo workspace thread.
---

# Multi-repository workspace sessions

A Workspaces session has one common root and an isolated Git worktree for each selected repository. The **Workspaces directory** plugin setting (`bb plugin config workspaces set workspacesDirectory '~/bb-workspaces'`) controls where new workspaces are stored. Each workspace gets a stable `ws_…` folder with its definition and `sessions/session_…/` data. Choices are resolved on the BB server and the execution machine; existing workspace locations do not change when the setting changes. Do not edit the generated `workspace.json` directly.

## Discover the session

1. Read `session.json` at the session root. Treat its repository list as the authoritative scope for this task.
2. Read the root `AGENTS.md` for the repository map and shared workspace guidance.
3. Before modifying a repository, enter its `repos/<alias>` directory and read every applicable `AGENTS.md` in that repository.

Do not search for or modify sibling repositories that are absent from `session.json`.

## Work across repositories

- Run Git commands from the specific `repos/<alias>` checkout they apply to. The session root is not itself a Git repository.
- Keep changes separated by repository and report validation results for each repository.
- When an interface change spans repositories, update the producer and consumers coherently, then run the narrow tests in every affected checkout.
- Do not move files between repositories as a substitute for making the corresponding repository changes.
- Do not edit `session.json` manually, or remove session worktrees yourself.
- If a repository already belongs to this saved workspace but is absent from `session.json`, you may call `workspace_add_repository` for a concrete missing dependency. Include the reason it is required and proceed only after the tool reports that its worktree is ready; then re-read `session.json`.

## Manage sessions and workspaces from the CLI

The `bb workspaces` CLI covers the same lifecycle as the UI; use it when the UI is unavailable or when scripting:

```bash
bb workspaces list --json
bb workspaces show <workspace-id> --json
bb workspaces sessions --workspace <workspace-id> --json
bb workspaces session show <session-id> --json
bb workspaces session start <workspace-id> --prompt <text> [--project <alias|id|name>]... [--host <host-id>]
bb workspaces session rename <session-id> <new-name>
bb workspaces session archive <session-id>
bb workspaces session cleanup <session-id>   # requires the session to be archived first
bb workspaces repo status <session-id> <project-id> --json
```

All commands accept `--json`; failures exit non-zero with a typed error code (`workspace_not_found`, `session_not_found`, `revision_conflict`, …). Prefer `repo status` over raw Git commands when you only need to know whether a worktree is dirty or ahead of its base. Destructive commands (`bb workspaces remove`) require `--yes`.
