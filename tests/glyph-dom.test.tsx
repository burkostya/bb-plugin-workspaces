// @vitest-environment jsdom
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { it } from "vitest";
import { CompactViewportOverrideProvider } from "../components/ui/hooks/use-compact-viewport";
import type { WorkspaceSidebarData } from "../src/sidebar-contract";

const membership: WorkspaceSidebarData = {
  workspaces: [{ id: "ws_a", name: "ott", icon: "Cloud", projectIds: ["proj_shared"] },
    { id: "ws_b", name: "Platform", icon: "", projectIds: ["proj_app"] }],
  sessions: [], hubProjectId: "proj_hub",
};

it("dumps glyph DOM", async () => {
  const app = await loadPluginApp(() => import("../app"));
  const Sidebar = app.navPanels.find(({ id }) => id === "workspaces")?.experimental_sidebar;
  if (!Sidebar) throw new Error("Missing Workspace section sidebar registration");
  const view = await renderSlot({ component: (props: { subPath: string }) => <CompactViewportOverrideProvider isCompactViewport={false}>
    <Sidebar {...props} />
  </CompactViewportOverrideProvider> }, { subPath: "" }, {
    context: { projectId: "proj_shared", threadId: undefined },
    rpc: { sidebar: () => membership, listPreferences: () => ({ preferences: { rowActions: [] } }) },
    sidebarThreads: { status: "ready", projects: [{ id: "proj_shared", name: "Shared" }, { id: "proj_app", name: "App" }], threads: [] } as never,
  });
  await new Promise((r) => setTimeout(r, 300));
  const html = view.container.innerHTML;
  console.log("SECTIONS:", [...html.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]).join(", "));
  const start = html.indexOf('aria-label="ott"', html.indexOf('aria-label="Manage workspaces"'));
  // eslint-disable-next-line no-console
  console.log("OTT_ROW:\n" + html.slice(Math.max(0, start - 200), start + 2200));
});
