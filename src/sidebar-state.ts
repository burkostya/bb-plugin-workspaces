import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

// Persisted sidebar collapse state, mirroring the built-in thread-list's kv-backed preferences:
// the server stores a JSON array of branch keys, and the client debounces writes.
export const COLLAPSED_KEYS_LIMIT = 5_000;
export const collapsedKeysSchema = z.array(z.string().min(1).max(200)).max(COLLAPSED_KEYS_LIMIT);

export const sidebarStateContract = defineRpcContract({
  sidebar_collapsed_get: { input: z.null(), output: z.object({ keys: collapsedKeysSchema }) },
  sidebar_collapsed_set: {
    input: z.object({ keys: collapsedKeysSchema }).strict(),
    output: z.object({ keys: collapsedKeysSchema }),
  },
});
