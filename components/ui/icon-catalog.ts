import type { IconSvgElement } from "@hugeicons/react";

/**
 * The full Hugeicons free catalog, loaded lazily so the plugin bundle stays small
 * until a workspace icon picker is actually opened.
 */
export type CatalogIcon = {
  /** Hugeicons display name, e.g. "FolderGitTwo". */
  name: string;
  icon: IconSvgElement;
};

export const WORKSPACE_DEFAULT_ICON_NAME = "Layers";

let catalogIcons: readonly CatalogIcon[] | null = null;
let catalogByName: ReadonlyMap<string, CatalogIcon> | null = null;
let catalogLoad: Promise<readonly CatalogIcon[]> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function getWorkspaceIconCatalog(): readonly CatalogIcon[] | null {
  return catalogIcons;
}

export function findWorkspaceIcon(name: string): CatalogIcon | null {
  return catalogByName?.get(name) ?? null;
}

export function subscribeWorkspaceIconCatalog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Resolves the whole Hugeicons free catalog once; repeated calls share one import. */
export function preloadWorkspaceIconCatalog(): Promise<readonly CatalogIcon[]> {
  if (catalogIcons !== null) return Promise.resolve(catalogIcons);
  catalogLoad ??= import("@hugeicons/core-free-icons").then((module) => {
    const icons: CatalogIcon[] = [];
    for (const [key, value] of Object.entries(module)) {
      if (key.endsWith("Icon") && Array.isArray(value)) icons.push({ name: key.slice(0, -"Icon".length), icon: value as IconSvgElement });
    }
    icons.sort((left, right) => left.name.localeCompare(right.name));
    catalogIcons = icons;
    catalogByName = new Map(icons.map((entry) => [entry.name, entry]));
    notify();
    return icons;
  });
  return catalogLoad.catch((cause: unknown) => {
    catalogLoad = null;
    throw cause;
  });
}
