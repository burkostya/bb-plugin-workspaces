import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { cn } from "../../lib/utils";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import {
  WORKSPACE_DEFAULT_ICON_NAME,
  findWorkspaceIcon,
  getWorkspaceIconCatalog,
  preloadWorkspaceIconCatalog,
  subscribeWorkspaceIconCatalog,
} from "./icon-catalog";

/** Renders a workspace icon by Hugeicons name, falling back to the plugin default while the catalog loads. */
export function WorkspaceGlyph({ name, className, "aria-label": ariaLabel }: {
  name: string;
  className?: string;
  "aria-label"?: string;
}) {
  const catalog = useSyncExternalStore(subscribeWorkspaceIconCatalog, getWorkspaceIconCatalog, getWorkspaceIconCatalog);
  // The map lookup is cheap; memoizing on `name` alone would pin the fallback
  // forever when the catalog arrives after mount (stale resolved = null).
  const resolved = name === "" ? null : findWorkspaceIcon(name);
  const catalogLoaded = catalog !== null;
  useEffect(() => {
    if (name !== "" && findWorkspaceIcon(name) === null) void preloadWorkspaceIconCatalog().catch(() => undefined);
  }, [name]);
  if (name === "") return <Icon name={WORKSPACE_DEFAULT_ICON_NAME} className={className} aria-label={ariaLabel} />;
  if (resolved) return <HugeiconsIcon icon={resolved.icon} className={cn(className)} aria-label={ariaLabel} data-icon={name} />;
  if (catalogLoaded) return <Icon name={WORKSPACE_DEFAULT_ICON_NAME} className={className} aria-label={ariaLabel} />;
  return <Icon name={WORKSPACE_DEFAULT_ICON_NAME} className={cn(className, "opacity-50")} aria-label={ariaLabel ?? name} />;
}

const CHUNK = 300;
const INITIAL_CHUNK = 240;

/** Inline picker for a workspace icon across the full Hugeicons free catalog. */
export function WorkspaceIconPicker({ value, onChange, className }: {
  value: string;
  onChange: (name: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [visible, setVisible] = useState(INITIAL_CHUNK);
  const catalog = useSyncExternalStore(subscribeWorkspaceIconCatalog, getWorkspaceIconCatalog, getWorkspaceIconCatalog);
  useEffect(() => {
    if (open) void preloadWorkspaceIconCatalog().catch(() => undefined);
  }, [open]);
  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (normalized === "") return catalog ?? [];
    return (catalog ?? []).filter((entry) => entry.name.toLocaleLowerCase().includes(normalized));
  }, [catalog, query]);
  useEffect(() => { setVisible(INITIAL_CHUNK); }, [query, open]);
  const shown = filtered.slice(0, visible);
  return <div className={cn("space-y-2", className)}>
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-md border border-border p-1.5"><WorkspaceGlyph name={value} className="size-5" /></span>
      <span className="text-sm text-muted-foreground">{value === "" ? `Default icon (${WORKSPACE_DEFAULT_ICON_NAME})` : value}</span>
      <span className="flex gap-1">
        <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((current) => !current)}>{open ? "Hide icons" : "Choose icon"}</Button>
        {value !== "" ? <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>Reset to default</Button> : null}
      </span>
    </div>
    {open ? <div className="space-y-2 rounded-md border border-border p-2">
      <Input type="search" aria-label="Search icons" placeholder="Search icons by name…" value={query} onChange={(event) => setQuery(event.target.value)} autoFocus />
      {catalog === null ? <p role="status" className="px-2 py-6 text-center text-sm text-muted-foreground">Loading the icon catalog…</p>
        : filtered.length === 0 ? <p className="px-2 py-6 text-center text-sm text-muted-foreground">No icons match this search.</p>
          : <>
            <div role="listbox" aria-label="Workspace icons"
              className="grid max-h-56 grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-1 overflow-y-auto p-1"
              onScroll={(event) => {
                const element = event.currentTarget;
                if (element.scrollTop + element.clientHeight > element.scrollHeight - 160) setVisible((current) => Math.min(current + CHUNK, filtered.length));
              }}>
              {shown.map((entry) => <button key={entry.name} type="button" role="option" aria-selected={entry.name === value}
                aria-label={entry.name} title={entry.name} data-testid="workspace-icon-option"
                onClick={() => { onChange(entry.name); setOpen(false); }}
                className={cn("flex items-center justify-center rounded-md border p-2 hover:bg-muted/60", entry.name === value ? "border-foreground bg-muted" : "border-transparent")}>
                <HugeiconsIcon icon={entry.icon} className="size-5" />
              </button>)}
            </div>
            {filtered.length > visible ? <p className="text-center text-xs text-muted-foreground">Scroll for more, or narrow the search. Showing {visible} of {filtered.length}.</p> : null}
          </>}
    </div> : null}
  </div>;
}
