import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

// Read and write the bundled list's own preference so switching lists keeps the same actions.
export const THREAD_LIST_PLUGIN = "thread-list";
export const ROW_ACTION_LIMIT = 3;
export const DEFAULT_ROW_ACTIONS = ["bb--core/archive"] as const;
const rowActions = z.array(z.string()).max(ROW_ACTION_LIMIT);
const rowActionPreference = z.object({ key: z.literal("rowActions"), value: rowActions });

export const threadListPreferences = defineRpcContract({
  listPreferences: { input: z.null(), output: z.object({ preferences: z.object({
    rowActions,
    showProviderIcons: z.boolean().default(true),
    showRowMetadata: z.boolean().default(false),
  }) }) },
  setPreference: { input: rowActionPreference, output: rowActionPreference },
});
