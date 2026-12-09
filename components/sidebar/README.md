# BB sidebar row sources

Based on the MIT-licensed BB `desktop-v0.50.1` source (see [LICENSE.bb](LICENSE.bb)):

- `plugins/thread-list/app/rows/`: `ThreadRow.tsx`, `ThreadRowQuickActions.tsx`, `SidebarRowControls.tsx`, and `threadActionTarget.ts`.
- `packages/shared-ui/src/components/ui/`: row and hover-action classes, tooltips, shortcut pill, split mini-map, and the desktop dropdown subset used by quick-action choices.

The SDK exposes the title, status, menus and other primitives, but not Home's `ThreadRow`. This copy keeps the row rendering and native hover/action CSS. Workspace-specific inputs replace Home's private preference, selection, drag-ordering, and inline-renaming contexts. On touch, the thread menu remains available without a long press. Workspace and project rows reuse the same control and row styles.
