import { useCallback, useEffect, useRef, useState } from "react";
import { experimental_useRpcMutation, experimental_useRpcQuery } from "@get-bb/plugin-sdk/app";
import { sidebarStateContract } from "../src/sidebar-state";

const WRITE_DEBOUNCE_MS = 300;

export interface CollapsedKeysState {
  collapsed: ReadonlySet<string>;
  toggle: (key: string) => void;
}

// Mirrors the built-in thread-list sidebar: the collapse set lives in the plugin's kv storage,
// toggles apply immediately, and writes are debounced until the user pauses.
export function useCollapsedKeys(): CollapsedKeysState {
  const stored = experimental_useRpcQuery({ contract: sidebarStateContract, method: "sidebar_collapsed_get", input: null });
  const persist = experimental_useRpcMutation({ contract: sidebarStateContract, method: "sidebar_collapsed_set" });
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const edited = useRef(false);
  const pending = useRef<ReadonlySet<string> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mutate = useRef(persist.mutate);
  mutate.current = persist.mutate;

  useEffect(() => {
    // Seed the stored set once; a toggle that lands before the read resolves wins over it.
    if (edited.current || !stored.data) return;
    setCollapsed(new Set(stored.data.keys));
  }, [stored.data]);

  const flush = useCallback(() => {
    if (timer.current !== null) { clearTimeout(timer.current); timer.current = null; }
    const keys = pending.current;
    pending.current = null;
    if (keys === null) return;
    void mutate.current({ keys: [...keys] }).catch(() => { /* Keep the in-memory set when storage is unavailable. */ });
  }, []);

  useEffect(() => {
    if (!edited.current) return;
    pending.current = collapsed;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(flush, WRITE_DEBOUNCE_MS);
    return () => {
      if (timer.current !== null) { clearTimeout(timer.current); timer.current = null; }
    };
  }, [collapsed, flush]);

  // Persist a pending toggle when the sidebar unmounts before the debounce fires.
  useEffect(() => flush, [flush]);

  const toggle = useCallback((key: string) => {
    edited.current = true;
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  return { collapsed, toggle };
}
