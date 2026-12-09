import { ThreadChat, ThreadTitle, useBbNavigate } from "@get-bb/plugin-sdk/app";
import { Button } from "./ui/button";
import { Icon } from "./ui/icon";
import { workspacePanelHref, workspaceThreadSubPath } from "../src/workspace-routes";

export function WorkspaceThread({ threadId }: { threadId: string }) {
  const navigate = useBbNavigate();
  return (
    <section
      aria-label="Workspace thread"
      data-composer-owner-path={workspacePanelHref(workspaceThreadSubPath(threadId))}
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2">
        <h1 className="bb-thread-title flex-1 text-sm font-medium"><ThreadTitle threadId={threadId} /></h1>
        <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => navigate.toThread(threadId)}>
          <Icon name="ExternalLink" aria-hidden="true" />
          Open full thread
        </Button>
      </header>
      {/* Match BB's PageShell on the composer inset, leaving the sticky footer and fade full width. */}
      <ThreadChat
        key={threadId}
        threadId={threadId}
        layout="contained"
        className="min-w-0 flex-1 [&_[data-scroll-footer]>div>div:last-child]:mx-auto [&_[data-scroll-footer]>div>div:last-child]:max-w-[760px]"
      />
    </section>
  );
}
