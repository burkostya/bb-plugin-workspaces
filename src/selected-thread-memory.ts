// Shared with the core bb app under the same sessionStorage key: Home writes
// its current home route path here on every home navigation, and Workspaces
// reads it on section entry and writes the selected thread's route path here,
// so both destinations resume one current thread per tab.
const KEY = "bb.selected-thread-route";

export function readSelectedThreadRoutePath(): string | null {
  try {
    return globalThis.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function rememberSelectedThreadRoutePath(routePath: string): void {
  try {
    globalThis.sessionStorage.setItem(KEY, routePath);
  } catch {}
}