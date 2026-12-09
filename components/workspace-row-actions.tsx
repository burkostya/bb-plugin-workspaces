import { useState } from "react";
import { experimental_useThreadActionRegistrations } from "@get-bb/plugin-sdk/app";
import { ROW_ACTION_LIMIT } from "../src/thread-list-preferences";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

export function CustomizeRowActions({ keys, loading, loadFailed, onRetry, onSave, onClose }: {
  keys: readonly string[];
  loading: boolean;
  loadFailed: boolean;
  onRetry: () => void;
  onSave: (keys: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const registrations = experimental_useThreadActionRegistrations();
  const [draft, setDraft] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const slots = draft ?? Array.from({ length: ROW_ACTION_LIMIT }, (_, index) => keys[index] ?? "");
  function update(index: number, key: string) {
    const next = [...slots];
    const previousIndex = key ? slots.indexOf(key) : -1;
    if (previousIndex >= 0) next[previousIndex] = next[index];
    next[index] = key;
    setDraft(next);
  }
  async function save() {
    setSaving(true);
    setFailed(false);
    try { await onSave(slots.filter(Boolean)); }
    catch { setFailed(true); setSaving(false); return; }
    onClose();
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
    <DialogContent className="sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>Customize actions</DialogTitle>
        <DialogDescription>Pick up to three buttons to show on thread rows, from left to right. These settings are shared with the built-in Thread list.</DialogDescription>
      </DialogHeader>
      {loading ? <p role="status" className="text-sm text-muted-foreground">Loading actions…</p> : loadFailed ?
        <p role="alert" className="text-sm text-muted-foreground">Could not load Thread list settings. <button type="button" className="underline" onClick={onRetry}>Retry</button></p> :
        <div className="grid gap-2">
          {slots.map((key, index) => <label key={index} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-sm">
            <span>Button {index + 1}</span>
            <select className="h-8 rounded-md border bg-background px-2 text-sm" value={key} disabled={saving}
              onChange={(event) => update(index, event.target.value)}>
              <option value="">None</option>
              {key && !registrations.some((item) => item.key === key) ? <option value={key}>{key} (unavailable)</option> : null}
              {registrations.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
            </select>
          </label>)}
        </div>}
      {failed ? <p role="alert" className="text-sm text-destructive">Could not save actions. Try again.</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="button" disabled={saving || loading || loadFailed} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
