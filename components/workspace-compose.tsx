import { useEffect, useRef } from "react";
import {
  experimental_NewThreadComposer as NewThreadComposer,
  useBbNavigate,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import { workspaceThreadSubPath } from "../src/workspace-routes";

export function WorkspaceCompose({ projectId }: { projectId: string }) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  return (
    <section aria-label="New workspace thread" className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <header className="shrink-0 border-b border-border px-4 py-2">
        <h1 className="text-sm font-medium">New thread</h1>
      </header>
      <NewThreadComposer
        defaultProjectId={projectId}
        draftKey={`workspaces:project:${projectId}`}
        focusRequest={1}
        className="mx-auto min-h-0 w-full max-w-[760px] flex-1 px-4 pb-4"
        onSubmit={async (request) => {
          const thread = await sdk.threads.spawn({ ...request, origin: "app" });
          // If the user left this composer during submission, don't take them back to it.
          if (mounted.current) navigate.toPluginPanel("workspaces", { subPath: workspaceThreadSubPath(thread.id), replace: true });
        }}
      />
    </section>
  );
}
