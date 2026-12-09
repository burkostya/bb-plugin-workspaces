import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const SIDEBAR_TAG = "workspaces-sidebar";
const sidebarSchema = z.object({
  workspaces: z.array(z.object({
    id: z.string(), name: z.string(), icon: z.string(), projectIds: z.array(z.string()),
  })),
  sessions: z.array(z.object({ threadId: z.string(), workspaceId: z.string() })),
  hubProjectId: z.string().nullable(),
});
export type WorkspaceSidebarData = z.infer<typeof sidebarSchema>;

export const sidebarContract = defineRpcContract({
  sidebar: { input: z.null(), output: sidebarSchema, tags: () => [SIDEBAR_TAG] },
});
