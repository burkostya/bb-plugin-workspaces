// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { loadPluginApp, renderSlot, type RenderSlotOptions } from "@get-bb/plugin-sdk/testing/app";
import type { PluginSidebarProject, PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SIDEBAR_TAG, type WorkspaceSidebarData } from "../src/sidebar-contract";
import { CompactViewportOverrideProvider } from "../components/ui/hooks/use-compact-viewport";

afterEach(cleanup);

function project(id: string, name: string, isPersonal = false): PluginSidebarProject {
  return { id, name, isPersonal, href: `/projects/${id}`, settingsHref: `/projects/${id}/settings` };
}

function thread(id: string, projectId: string, title: string, overrides: Partial<PluginSidebarThread> = {}): PluginSidebarThread {
  return {
    id, projectId, title, displayTitle: title, titleFallback: null, href: `/projects/${projectId}/threads/${id}`,
    parentThreadId: null, lifecycleOwnerThreadId: null, parentNotifications: "auto", sourceThreadId: null,
    sectionId: null, originKind: null, originPluginId: null, providerId: "pi", status: "idle", runtimeStatus: "idle",
    queuedWork: "none", hasPendingInteraction: false, activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0, planMode: 0 },
    indicator: "none", indicatorLabel: null, isUnread: false, isPinned: false, pinnedAt: null, pinSortKey: null,
    isArchived: false, archivedAt: null, isHidden: false, environment: null, host: null,
    createdAt: 1, updatedAt: 1, lastReadAt: null, latestAttentionAt: 1, ...overrides,
  };
}

const sidebarProjects = [project("proj_shared", "Shared API"), project("proj_app", "Frontend"),
  project("proj_loose", "Unassigned repo"), project("proj_personal", "Personal", true), project("proj_hub", "Workspace Hub")];
const sidebarThreads = [thread("thr_shared", "proj_shared", "Update API"), thread("thr_unassigned", "proj_loose", "Loose thread"),
  thread("thr_personal", "proj_personal", "Personal thread", { indicator: "unread-success", isUnread: true }), thread("thr_session", "proj_hub", "Cross-repo task"),
  thread("thr_old", "proj_shared", "Archived task", { isArchived: true, archivedAt: 2 }),
  thread("thr_internal", "proj_shared", "Internal helper", { isHidden: true })];
const membership: WorkspaceSidebarData = {
  workspaces: [{ id: "ws_a", name: "Product", icon: "Cloud", projectIds: ["proj_shared", "proj_app"] },
    { id: "ws_b", name: "Platform", icon: "", projectIds: ["proj_shared"] }],
  sessions: [{ threadId: "thr_session", workspaceId: "ws_a" }], hubProjectId: "proj_hub",
};

async function renderSidebar(readMembership: () => WorkspaceSidebarData = () => membership, options: RenderSlotOptions = {}, isCompactViewport = true, subPath = "") {
  const app = await loadPluginApp(() => import("../app"));
  const Sidebar = app.navPanels.find(({ id }) => id === "workspaces")?.experimental_sidebar;
  if (!Sidebar) throw new Error("Missing Workspace section sidebar registration");
  return renderSlot({ component: (props: { subPath: string }) => <CompactViewportOverrideProvider isCompactViewport={isCompactViewport}>
    <Sidebar {...props} />
  </CompactViewportOverrideProvider> }, { subPath }, {
    context: { projectId: "proj_shared", threadId: "thr_shared" },
    ...options,
    rpc: {
      sidebar: readMembership,
      listPreferences: () => ({ preferences: { rowActions: ["bb--core/archive"] } }),
      sidebar_collapsed_get: () => ({ keys: [] }),
      sidebar_collapsed_set: (input: unknown) => ({ keys: (input as { keys: string[] }).keys }),
      ...options.rpc,
    },
    sidebarThreads: options.sidebarThreads ?? { status: "ready", projects: sidebarProjects, threads: sidebarThreads },
  });
}

describe("Workspace sidebar", () => {
  it("renders real BB projects and threads under each workspace without losing unassigned or personal threads", async () => {
    const view = await renderSidebar(() => membership, {}, true, "thread/thr_shared");
    const product = within(await view.findByRole("region", { name: "Product" }));
    const platform = within(view.getByRole("region", { name: "Platform" }));
    const productThread = within(product.getByRole("region", { name: "Shared API" })).getByRole("link", { name: "Open Update API" });
    const platformThread = within(platform.getByRole("region", { name: "Shared API" })).getByRole("link", { name: "Open Update API" });
    expect(productThread.getAttribute("href")).toBe("/plugins/workspaces/workspaces/thread/thr_shared");
    expect(platformThread.getAttribute("href")).toBe(productThread.getAttribute("href"));
    expect(productThread.getAttribute("aria-current")).toBe("page");
    expect(platformThread.getAttribute("aria-current")).toBe("page");
    expect(view.getByRole("link", { name: "Open Personal thread" }).getAttribute("aria-current")).toBeNull();
    expect(productThread.hasAttribute("data-sidebar-thread-shortcut-target")).toBe(true);
    expect(platformThread.hasAttribute("data-sidebar-thread-shortcut-target")).toBe(false);
    expect(within(product.getByRole("region", { name: "Multi-repo sessions" })).getByRole("link", { name: "Open Cross-repo task" })).toBeTruthy();
    expect(view.queryByRole("region", { name: "Workspace Hub" })).toBeNull();
    const unassigned = within(view.getByRole("region", { name: "Without a workspace" }));
    expect(within(unassigned.getByRole("region", { name: "Personal" })).getByRole("link", { name: "Open Personal thread" })).toBeTruthy();
    expect(unassigned.getByRole("link", { name: "Open Loose thread" })).toBeTruthy();
    expect(view.queryByRole("link", { name: "Open Internal helper" })).toBeNull();
    expect(view.queryByRole("link", { name: "Open Archived task" })).toBeNull();
    const create = view.getByRole("button", { name: "Create a workspace" });
    expect(create.textContent).toBe("");
    expect(create.nextElementSibling).toBe(view.getByRole("button", { name: "Show archived threads" }));
    fireEvent.click(create);
    expect(view.inspection.navigateCalls).toContainEqual({ method: "toPluginPanel", path: "workspaces", options: { subPath: "new" } });
    fireEvent.click(view.getByRole("button", { name: "Show archived threads" }));
    expect(product.getByRole("link", { name: "Open Archived task" })).toBeTruthy();
    view.lifecycle.unmount();
  });

  it("opens an empty workspace from the sidebar even without BB projects or threads", async () => {
    const view = await renderSidebar(() => ({
      workspaces: [{ id: "ws_planning", name: "Planning", icon: "", projectIds: [] }], sessions: [], hubProjectId: null,
    }), { sidebarThreads: { status: "ready", projects: [], threads: [] } });
    const planning = within(await view.findByRole("region", { name: "Planning" }));
    expect(planning.getByText("No projects")).toBeTruthy();
    const link = planning.getByRole("link", { name: "Planning" });
    expect(link.getAttribute("href")).toBe("/plugins/workspaces/workspaces/workspace/ws_planning");
    fireEvent.click(link);
    expect(view.inspection.navigateCalls).toContainEqual({ method: "toPluginPanel", path: "workspaces", options: { subPath: "workspace/ws_planning" } });
    view.lifecycle.unmount();
  });

  it("keeps the standard left padding on every workspace row label, overview link or not", async () => {
    const view = await renderSidebar();
    const product = await view.findByRole("region", { name: "Product" });
    const unassigned = view.getByRole("region", { name: "Without a workspace" });
    // A real workspace row carries an overview link, the synthetic one a plain
    // button; neither may drop the standard inset from the visible label.
    for (const region of [product, unassigned]) {
      const label = region.querySelector<HTMLElement>("[data-sidebar-rename-anchor]");
      expect(label?.classList.contains("pl-2")).toBe(true);
    }
  });

  it("shows the stored custom glyph in the sidebar row once the icon catalog arrives", async () => {
    const view = await renderSidebar();
    const product = await view.findByRole("region", { name: "Product" });
    // The row mounts before the lazily imported Hugeicons catalog resolves; the
    // glyph must swap from the default to the stored name, not stay pinned.
    await waitFor(() => {
      expect(product.querySelector('[data-icon="Cloud"]')).toBeTruthy();
    }, { timeout: 15000 });
  });

  it("nests visible descendants under parents in each workspace without duplicating shortcut targets", async () => {
    const child = thread("thr_child", "proj_shared", "Child", { parentThreadId: "thr_shared", updatedAt: 3 });
    const olderChild = thread("thr_older_child", "proj_shared", "Older child", { parentThreadId: "thr_shared", updatedAt: 2 });
    const grandchild = thread("thr_grandchild", "proj_shared", "Grandchild", { parentThreadId: child.id, updatedAt: 4 });
    const view = await renderSidebar(() => membership, {
      sidebarThreads: { status: "ready", projects: sidebarProjects, threads: [...sidebarThreads, olderChild, grandchild, child] },
    }, true, "thread/thr_child");
    for (const workspace of ["Product", "Platform"]) {
      const repo = within(within(await view.findByRole("region", { name: workspace })).getByRole("region", { name: "Shared API" }));
      const parent = repo.getByRole("link", { name: "Open Update API" });
      const childLink = repo.getByRole("link", { name: "Open Child" });
      const grandchildLink = repo.getByRole("link", { name: "Open Grandchild" });
      const children = parent.closest("li")!.querySelector<HTMLUListElement>(":scope > ul")!;
      expect(childLink.closest("li")?.parentElement).toBe(children);
      expect(grandchildLink.closest("ul")?.parentElement).toBe(childLink.closest("li"));
      expect(within(children).getAllByRole("link").map((link) => link.getAttribute("aria-label")))
        .toEqual(["Open Child", "Open Grandchild", "Open Older child"]);
      expect(childLink.getAttribute("aria-current")).toBe("page");
      expect(childLink.hasAttribute("data-sidebar-thread-shortcut-target")).toBe(workspace === "Product");
    }
  });

  it("shows a working loader on a project row only while any thread in its subtree is busy", async () => {
    const busy = thread("thr_busy", "proj_shared", "Busy task", { status: "active" });
    const startingChild = thread("thr_starting_child", "proj_shared", "Starting child", { parentThreadId: "thr_busy", status: "starting" });
    const idle = thread("thr_idle", "proj_app", "Idle frontend", { status: "idle" });
    const view = await renderSidebar(() => membership, {
      sidebarThreads: { status: "ready", projects: sidebarProjects, threads: [...sidebarThreads, busy, startingChild, idle] },
    });
    const product = within(await view.findByRole("region", { name: "Product" }));
    const shared = product.getByRole("region", { name: "Shared API" });
    expect(within(shared).getByRole("status", { name: "Shared API has working threads" })).toBeTruthy();
    // The busy thread's workspace row stays free of a loader.
    expect(product.queryByRole("status", { name: "Product has working threads" })).toBeNull();
    // A sibling project without busy threads has none either.
    const frontend = within(product.getByRole("region", { name: "Frontend" }));
    expect(frontend.queryByRole("status")).toBeNull();
    view.lifecycle.unmount();

    const quiet = await renderSidebar(() => membership, {
      sidebarThreads: { status: "ready", projects: sidebarProjects, threads: [...sidebarThreads, thread("thr_stopping", "proj_shared", "Stopping task", { status: "stopping" })] },
    }, true, "");
    const productQuiet = within(await quiet.findByRole("region", { name: "Product" }));
    expect(within(productQuiet.getByRole("region", { name: "Shared API" })).getByRole("status", { name: /has working threads/ })).toBeTruthy();
    quiet.lifecycle.unmount();

    const settled = await renderSidebar(() => membership, {
      sidebarThreads: { status: "ready", projects: sidebarProjects, threads: [...sidebarThreads, thread("thr_done", "proj_shared", "Done task", { status: "idle" })] },
    });
    const productSettled = within(await settled.findByRole("region", { name: "Product" }));
    expect(productSettled.getByRole("region", { name: "Shared API" }).querySelector("[role=status]")).toBeNull();
    settled.lifecycle.unmount();
  });

  it("keeps children at the group root when their parent is filtered out and groups foreign-parented ones under a shadow", async () => {
    const threads = [...sidebarThreads,
      thread("thr_live_child", "proj_shared", "Active child", { parentThreadId: "thr_old" }),
      thread("thr_hidden_child", "proj_shared", "Visible child of hidden parent", { parentThreadId: "thr_internal" }),
      thread("thr_session_child", "proj_shared", "Project child of session", { parentThreadId: "thr_session" }),
      thread("thr_other_project_child", "proj_app", "Child in Frontend", { parentThreadId: "thr_shared" }),
    ];
    const view = await renderSidebar(() => membership, { sidebarThreads: { status: "ready", projects: sidebarProjects, threads } });
    const product = within(await view.findByRole("region", { name: "Product" }));
    for (const [projectName, title] of [
      ["Shared API", "Active child"], ["Shared API", "Visible child of hidden parent"],
    ]) {
      const repo = product.getByRole("region", { name: projectName });
      const link = within(repo).getByRole("link", { name: `Open ${title}` });
      // The root list is the one the section carries directly; nested lists hold foreign copies.
      expect(link.closest("li")?.parentElement).toBe(repo.querySelector(":scope > ul"));
    }
    // A parent from another group draws a shadow stub that groups the children instead.
    for (const [projectName, title, shadowTitle] of [
      ["Shared API", "Project child of session", "Cross-repo task"],
      ["Frontend", "Child in Frontend", "Update API"],
    ]) {
      const repo = product.getByRole("region", { name: projectName });
      const shadow = within(repo).getByRole("link", { name: `Open ${shadowTitle}` })
        .closest(".bb-sidebar-hover-actions-row") as HTMLElement;
      expect(shadow.classList.contains("opacity-60")).toBe(true);
      const link = within(repo).getByRole("link", { name: `Open ${title}` });
      expect(link.closest("li")?.parentElement).toBe(shadow.closest("li")!.querySelector("ul"));
    }
    expect(product.queryByRole("link", { name: "Open Internal helper" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Show archived threads" }));
    const archivedParent = product.getByRole("link", { name: "Open Archived task" });
    expect(within(archivedParent.closest("li")!).getByRole("link", { name: "Open Active child" })).toBeTruthy();
  });

  it("nests a child from another project under its parent, dimmed, with a jump back to its own row", async () => {
    const crossChild = thread("thr_cross_child", "proj_app", "Cross child", { parentThreadId: "thr_shared", updatedAt: 3 });
    const sameChild = thread("thr_same_child", "proj_shared", "Same child", { parentThreadId: "thr_shared", updatedAt: 4 });
    const view = await renderSidebar(() => membership, {
      sidebarThreads: { status: "ready", projects: sidebarProjects, threads: [...sidebarThreads, crossChild, sameChild] },
    });
    const product = within(await view.findByRole("region", { name: "Product" }));
    const shared = product.getByRole("region", { name: "Shared API" });
    const nested = within(shared).getByRole("link", { name: "Open Update API" }).closest("li")!.querySelector<HTMLUListElement>(":scope > ul")!;
    const foreign = within(nested).getByRole("link", { name: "Open Cross child" });
    const frontend = within(product.getByRole("region", { name: "Frontend" }));
    const native = frontend.getByRole("link", { name: "Open Cross child" });
    // The native copy nests under a shadow of its foreign parent in its own project.
    const frontendShadow = frontend.getByRole("link", { name: "Open Update API" })
      .closest(".bb-sidebar-hover-actions-row") as HTMLElement;
    expect(native.closest("li")?.parentElement).toBe(frontendShadow.closest("li")!.querySelector("ul"));
    // Only the nested copy is dimmed and carries the jump control.
    const foreignRow = foreign.closest(".bb-sidebar-hover-actions-row") as HTMLElement;
    const nativeRow = native.closest(".bb-sidebar-hover-actions-row") as HTMLElement;
    expect(foreignRow.classList.contains("opacity-60")).toBe(true);
    expect(nativeRow.classList.contains("opacity-60")).toBe(false);
    expect(within(foreignRow).getByRole("button", { name: "Open Cross child in its project" })).toBeTruthy();
    // The jump arrow trails the branch so the hover-actions overlay never covers it.
    expect(foreignRow.querySelector("[data-sidebar-thread-trailing]")!.lastElementChild?.tagName).toBe("BUTTON");
    expect(within(nativeRow).queryByRole("button", { name: /Open Cross child in its project/ })).toBeNull();
    // A same-project child nests plain, without a jump button.
    const sameRow = within(nested).getByRole("link", { name: "Open Same child" }).closest(".bb-sidebar-hover-actions-row") as HTMLElement;
    expect(sameRow.classList.contains("opacity-60")).toBe(false);
    expect(within(sameRow).queryByRole("button", { name: / in its project$/ })).toBeNull();
    // Shortcut targets and the home marker stay on the native row only.
    expect(foreign.hasAttribute("data-sidebar-thread-shortcut-target")).toBe(false);
    expect(native.hasAttribute("data-sidebar-thread-shortcut-target")).toBe(true);
    expect(foreign.getAttribute("data-sidebar-thread-home")).toBeNull();
    expect(native.getAttribute("data-sidebar-thread-home")).toBe("ws_a|project:proj_app");
    view.lifecycle.unmount();
  });

  it("groups a project's roots with a foreign parent under one dimmed shadow of that parent", async () => {
    const child = thread("thr_loose_child", "proj_loose", "Loose child", { parentThreadId: "thr_shared", updatedAt: 3 });
    const sibling = thread("thr_loose_sibling", "proj_loose", "Loose sibling", { parentThreadId: "thr_shared", updatedAt: 4 });
    const view = await renderSidebar(() => membership, {
      sidebarThreads: { status: "ready", projects: sidebarProjects, threads: [...sidebarThreads, child, sibling] },
    });
    await view.findByRole("region", { name: "Product" });
    const unassigned = within(view.getByRole("region", { name: "Without a workspace" }));
    const loose = within(unassigned.getByRole("region", { name: "Unassigned repo" }));
    const shadowRow = loose.getByRole("link", { name: "Open Update API" })
      .closest(".bb-sidebar-hover-actions-row") as HTMLElement;
    // The shadow is a dimmed pointer with a jump back to the parent's own row.
    expect(shadowRow.classList.contains("opacity-60")).toBe(true);
    expect(within(shadowRow).getByRole("button", { name: "Open Update API in its project" })).toBeTruthy();
    expect(shadowRow.querySelector("[data-sidebar-thread-shortcut-target]")).toBeNull();
    const group = shadowRow.closest("li")!.querySelector("ul")!;
    const childRow = within(group).getByRole("link", { name: "Open Loose child" })
      .closest(".bb-sidebar-hover-actions-row") as HTMLElement;
    const siblingRow = within(group).getByRole("link", { name: "Open Loose sibling" })
      .closest(".bb-sidebar-hover-actions-row") as HTMLElement;
    // Both roots sharing the foreign parent live under the one shadow, and stay undimmed.
    expect(group.querySelectorAll(":scope > li")).toHaveLength(2);
    expect(childRow.classList.contains("opacity-60")).toBe(false);
    expect(siblingRow.classList.contains("opacity-60")).toBe(false);
    expect(within(childRow).queryByRole("button", { name: / in its project$/ })).toBeNull();
    expect(within(siblingRow).queryByRole("button", { name: / in its project$/ })).toBeNull();
    // Unrelated roots stay at the project root.
    expect(loose.getByRole("link", { name: "Open Loose thread" })).toBeTruthy();
    // The parent's native row in its own project keeps no shadow styling.
    const native = within(within(view.getByRole("region", { name: "Product" })).getByRole("region", { name: "Shared API" }))
      .getByRole("link", { name: "Open Update API" }).closest(".bb-sidebar-hover-actions-row") as HTMLElement;
    expect(native.classList.contains("opacity-60")).toBe(false);
    view.lifecycle.unmount();
  });

  it("jumps from the nested copy to the thread's own project row and expands its branch", async () => {
    const crossChild = thread("thr_cross_child", "proj_loose", "Cross child", { parentThreadId: "thr_shared", updatedAt: 3 });
    const scrollIntoView = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView as unknown as Element["scrollIntoView"];
    try {
      const view = await renderSidebar(() => membership, {
        sidebarThreads: { status: "ready", projects: sidebarProjects, threads: [...sidebarThreads, crossChild] },
      });
      const product = within(await view.findByRole("region", { name: "Product" }));
      fireEvent.click(view.getByRole("button", { name: "Collapse Without a workspace" }));
      const shared = product.getByRole("region", { name: "Shared API" });
      const foreign = within(within(shared).getByRole("link", { name: "Open Update API" }).closest("li")!.querySelector("ul")!)
        .getByRole("link", { name: "Open Cross child" });
      const jump = within(foreign.closest(".bb-sidebar-hover-actions-row")!)
        .getByRole("button", { name: "Open Cross child in its project" });
      fireEvent.click(jump);
      await waitFor(() => expect(view.queryByRole("region", { name: "Personal" })).toBeTruthy());
      // Selection lives in the route: the jump must navigate to the home thread, or the
      // sidebar keeps highlighting the thread the jump started from.
      expect(view.inspection.navigateCalls).toEqual([
        { method: "toPluginPanel", path: "workspaces", options: { subPath: "thread/thr_cross_child" } },
      ]);
      expect(scrollIntoView).toHaveBeenCalled();
      const native = document.querySelector<HTMLElement>(
        '[data-sidebar-thread-id="thr_cross_child"][data-sidebar-thread-home="unassigned|project:proj_loose"]',
      );
      expect(native).toBeTruthy();
      expect(document.activeElement).toBe(native);
      view.lifecycle.unmount();
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("opens threads and the project composer inside Workspaces, expanding the project if needed", async () => {
    const view = await renderSidebar();
    const platform = within(await view.findByRole("region", { name: "Platform" }));
    fireEvent.click(view.getByRole("button", { name: "Collapse Product" }));
    const threadLink = platform.getByRole("link", { name: "Open Update API" });
    expect(view.getAllByRole("link", { name: "Open Update API" })).toHaveLength(1);
    expect(threadLink.hasAttribute("data-sidebar-thread-shortcut-target")).toBe(true);
    fireEvent.click(threadLink);
    fireEvent.click(platform.getByRole("button", { name: "Collapse Shared API" }));
    expect(platform.queryByRole("link", { name: "Open Update API" })).toBeNull();
    const createThread = platform.getByRole("button", { name: "New thread in Shared API" });
    expect(createThread.closest(".bb-sidebar-hover-actions")?.getAttribute("data-sidebar-hover-actions-mobile")).toBe("always");
    fireEvent.click(createThread);
    expect(platform.getByRole("link", { name: "Open Update API" })).toBeTruthy();
    expect(view.inspection.navigateCalls).toEqual([
      { method: "toPluginPanel", path: "workspaces", options: { subPath: "thread/thr_shared" } },
      { method: "toPluginPanel", path: "workspaces", options: { subPath: "compose/proj_shared" } },
    ]);
    view.lifecycle.unmount();
  });

  it("highlights the selected workspace and opens its overview or settings from the row", async () => {
    const view = await renderSidebar(() => membership, {}, true, "workspace/ws_a/settings");
    const product = within(await view.findByRole("region", { name: "Product" }));
    const overview = product.getByRole("link", { name: "Product" });
    expect(overview.getAttribute("aria-current")).toBe("page");
    fireEvent.click(overview);
    fireEvent.click(product.getByRole("button", { name: "Settings for Product" }));
    fireEvent.click(view.getByRole("button", { name: "Manage workspaces" }));
    expect(view.inspection.navigateCalls).toEqual([
      { method: "toPluginPanel", path: "workspaces", options: { subPath: "workspace/ws_a" } },
      { method: "toPluginPanel", path: "workspaces", options: { subPath: "workspace/ws_a/settings" } },
      { method: "toPluginPanel", path: "workspaces", options: { subPath: "manage" } },
    ]);
    const unassigned = within(view.getByRole("region", { name: "Without a workspace" }));
    expect(unassigned.queryByRole("button", { name: /Settings for/ })).toBeNull();
  });

  it("refreshes membership after a workspace change and keeps session threads reachable after removal", async () => {
    let next = membership;
    const view = await renderSidebar(() => next);
    await view.findByRole("region", { name: "Product" });
    next = { workspaces: [], sessions: [], hubProjectId: "proj_hub" };
    await view.behavior.experimental_invalidateRpc([SIDEBAR_TAG]);
    await waitFor(() => expect(view.queryByRole("region", { name: "Product" })).toBeNull());
    const unassigned = within(view.getByRole("region", { name: "Without a workspace" }));
    expect(unassigned.getByRole("link", { name: "Open Update API" })).toBeTruthy();
    expect(within(unassigned.getByRole("region", { name: "Workspace Hub" })).getByRole("link", { name: "Open Cross-repo task" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Create a workspace" })).toBeTruthy();
    view.lifecycle.unmount();
  });

  it("uses the built-in row-action preferences and edits them from the thread menu", async () => {
    let keys = ["bb--core/pin"];
    const save = vi.fn((input: unknown) => {
      const { key, value } = input as { key: string; value: string[] };
      keys = value;
      return { key, value };
    });
    const pin = vi.fn(async () => {});
    const entries = [
      { key: "bb--core/pin", pluginId: "bb--core", group: "state", action: { label: "Pin", icon: "Pin", run: pin } },
      { key: "push/notifications", pluginId: "push", group: "state", action: { label: "Notifications", icon: "Bell", detail: "On", run: async () => {},
        choices: { items: [{ id: "mute", label: "Mute" }] } } },
    ] as const;
    const view = await renderSidebar(() => membership, {
      rpc: { listPreferences: () => ({ preferences: { rowActions: keys } }), setPreference: save },
      threadActions: () => entries,
      threadActionRegistrations: entries.map(({ key, pluginId, action }) => ({ key, pluginId, title: action.label, icon: action.icon })),
    }, false);
    const personal = within(view.getByRole("region", { name: "Personal" }));
    fireEvent.click(await personal.findByRole("button", { name: "Pin" }));
    expect(pin).toHaveBeenCalledOnce();
    expect(view.inspection.navigateCalls).toEqual([]);
    const trigger = personal.getByRole("button", { name: "Thread actions" });
    const toolbar = trigger.closest(".bb-sidebar-hover-actions");
    const row = trigger.closest(".bb-sidebar-hover-actions-row");
    expect(toolbar?.hasAttribute("data-sidebar-hover-actions-open")).toBe(false);
    expect(row?.querySelector(".bb-sidebar-hover-actions-fade [data-thread-status-glyph='unread-success']")).toBeTruthy();
    fireEvent.click(trigger);
    expect(toolbar?.getAttribute("data-sidebar-hover-actions-open")).toBe("true");
    expect(row?.querySelector(".bb-sidebar-hover-actions-fade")?.getAttribute("data-sidebar-hover-actions-open")).toBe("true");
    fireEvent.click(view.getByRole("menuitem", { name: "Customize actions" }));
    const editor = within(await view.findByRole("dialog", { name: "Customize actions" }));
    expect((editor.getByRole("combobox", { name: "Button 1" }) as HTMLSelectElement).value).toBe("bb--core/pin");
    fireEvent.change(editor.getByRole("combobox", { name: "Button 1" }), { target: { value: "push/notifications" } });
    fireEvent.click(editor.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(view.queryByRole("dialog", { name: "Customize actions" })).toBeNull());
    expect(save).toHaveBeenCalledWith({ key: "rowActions", value: ["push/notifications"] });
    expect(personal.queryByRole("button", { name: "Pin" })).toBeNull();
    expect(toolbar?.hasAttribute("data-sidebar-hover-actions-open")).toBe(false);
    const choiceTrigger = await personal.findByRole("button", { name: "Notifications, On" });
    expect(choiceTrigger.getAttribute("aria-haspopup")).toBe("menu");
    view.lifecycle.unmount();
  });

  it("collapses a parent thread's children from the row chevron and restores them", async () => {
    const child = thread("thr_child", "proj_shared", "Child", { parentThreadId: "thr_shared", updatedAt: 3 });
    const view = await renderSidebar(() => membership, {
      sidebarThreads: { status: "ready", projects: sidebarProjects, threads: [...sidebarThreads, child] },
    });
    const product = within(await view.findByRole("region", { name: "Product" }));
    const platform = within(view.getByRole("region", { name: "Platform" }));
    const repo = within(product.getByRole("region", { name: "Shared API" }));
    const title = repo.getByRole("link", { name: "Open Update API" }).parentElement!.querySelector(".bb-thread-title")!;
    const chevron = repo.getByRole("button", { name: "Collapse Update API threads" });
    // The toggle chevron trails the thread title, like the built-in Threads sidebar.
    expect(chevron.previousElementSibling).toBe(title.parentElement);
    expect(chevron.previousElementSibling!.contains(title)).toBe(true);
    fireEvent.click(chevron);
    expect(repo.queryByRole("link", { name: "Open Child" })).toBeNull();
    // The same thread collapses in every workspace where it appears.
    expect(platform.queryByRole("link", { name: "Open Child" })).toBeNull();
    const expand = repo.getByRole("button", { name: "Expand Update API threads" });
    fireEvent.click(expand);
    expect(repo.getByRole("link", { name: "Open Child" })).toBeTruthy();
    expect(platform.getByRole("link", { name: "Open Child" })).toBeTruthy();
    view.lifecycle.unmount();
  });

  it("places the workspace collapse chevron after the workspace name", async () => {
    const view = await renderSidebar();
    const product = within(await view.findByRole("region", { name: "Product" }));
    const chevron = product.getByRole("button", { name: "Collapse Product" });
    // The chevron trails the name text instead of sitting at the far row edge.
    expect(chevron.previousElementSibling?.textContent).toBe("Product");
    expect(chevron.parentElement?.contains(product.getByRole("link", { name: "Product" }))).toBe(false);
    view.lifecycle.unmount();
  });

  it("persists collapsed branches across sidebar remounts like the built-in thread list", async () => {
    const storedKeys: string[] = [];
    const writes: string[][] = [];
    const render = async () => {
      const app = await loadPluginApp(() => import("../app"));
      const Sidebar = app.navPanels.find(({ id }) => id === "workspaces")?.experimental_sidebar;
      if (!Sidebar) throw new Error("Missing Workspace section sidebar registration");
      return renderSlot({ component: (props: { subPath: string }) => <CompactViewportOverrideProvider isCompactViewport={true}>
        <Sidebar {...props} />
      </CompactViewportOverrideProvider> }, { subPath: "" }, {
        context: { projectId: "proj_shared", threadId: "thr_shared" },
        rpc: {
          sidebar: () => membership,
          listPreferences: () => ({ preferences: { rowActions: ["bb--core/archive"] } }),
          sidebar_collapsed_get: () => ({ keys: [...storedKeys] }),
          sidebar_collapsed_set: (input: unknown) => {
            const keys = (input as { keys: string[] }).keys;
            writes.push([...keys]);
            storedKeys.length = 0;
            storedKeys.push(...keys);
            return { keys: [...storedKeys] };
          },
        },
        sidebarThreads: { status: "ready", projects: sidebarProjects, threads: sidebarThreads },
      });
    };
    const view = await render();
    const product = within(await view.findByRole("region", { name: "Product" }));
    // Unmounting before the debounce fires still persists the pending toggle.
    fireEvent.click(product.getByRole("button", { name: "Collapse Product" }));
    view.lifecycle.unmount();
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual(["workspace:ws_a"]);
    // The next mount restores the stored collapse set.
    const reopened = await render();
    expect(await reopened.findByRole("button", { name: "Expand Product" })).toBeTruthy();
    expect(within(reopened.getByRole("region", { name: "Product" })).queryByRole("region", { name: "Shared API" })).toBeNull();
    // Expanding again writes the emptied set once the debounce settles.
    fireEvent.click(reopened.getByRole("button", { name: "Expand Product" }));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toEqual([]);
    reopened.lifecycle.unmount();
    const third = await render();
    expect(await third.findByRole("button", { name: "Collapse Product" })).toBeTruthy();
    expect(within(third.getByRole("region", { name: "Product" })).getByRole("region", { name: "Shared API" })).toBeTruthy();
    third.lifecycle.unmount();
  });

  it("adds a separate Workspaces destination without replacing the Home thread list", async () => {
    const app = await loadPluginApp(() => import("../app"));
    const workspaces = app.navPanels.find(({ id }) => id === "workspaces");
    expect(workspaces?.experimental_sidebar).toBeTypeOf("function");
    expect(workspaces?.experimental_hideFromNavigation).not.toBe(true);
    expect(app.threadLists).toEqual([]);
    expect(app.experimentalSidebarFooterItems).toEqual([]);
  });

  it("keeps projects and threads visible when membership fails", async () => {
    const view = await renderSidebar(() => { throw new Error("Unavailable"); });
    expect(await view.findByText(/Could not load workspaces/)).toBeTruthy();
    expect(view.getByRole("link", { name: "Open Personal thread" })).toBeTruthy();
    view.lifecycle.unmount();
  });
});
