// Adapted from BB 0.50.1 plugins/thread-list/app/rows/ThreadRow.tsx (see LICENSE.bb).
import { memo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  experimental_resolveThreadStatus,
  experimental_ThreadActionsContextMenu as ThreadActionsContextMenu,
  experimental_ThreadActionsMenu as ThreadActionsMenu,
  experimental_ThreadStatusGlyph as ThreadStatusGlyph,
  experimental_ThreadRowMetadata as ThreadRowMetadata,
  experimental_THREAD_ACTION_GROUPS,
  experimental_useThreadActions,
  experimental_useSidebarThreadSplit,
  experimental_ProviderIcon as ProviderIcon,
  ThreadTitle,
  useBbNavigate,
  useSidebarThreadDraft,
  useSidebarThreadRowStatus,
  useSidebarThreadShortcut,
  type PluginProvidersState,
  type PluginSidebarThread,
  type PluginThreadActionsTriggerProps,
  type PluginThreadStatus,
} from "@get-bb/plugin-sdk/app";
import { Button } from "../ui/button";
import { Icon } from "../ui/icon";
import { useIsCompactViewport } from "../ui/hooks/use-compact-viewport";
import { LIST_HOVER_TRANSITION } from "../ui/motion";
import {
  COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS,
  COARSE_POINTER_ICON_SIZE_CLASS,
  COARSE_POINTER_ROW_ACTION_SIZE_CLASS,
  COARSE_POINTER_ROW_HEIGHT_CLASS,
} from "../ui/coarse-pointer-sizing";
import { cn } from "../../lib/utils";
import { workspacePanelHref, workspaceThreadSubPath } from "../../src/workspace-routes";
import { SidebarRowControls } from "./SidebarRowControls";
import { SidebarChildToggleChevron } from "./SidebarChildToggleChevron";
import { ThreadRowQuickActions } from "./ThreadRowQuickActions";
import { ShortcutPill } from "./shortcut-pill";
import { SplitPaneMiniMap } from "./split-pane-mini-map";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import {
  SIDEBAR_HOVER_ACTIONS_CLASS,
  SIDEBAR_HOVER_ACTIONS_FADE_CLASS,
  SIDEBAR_HOVER_ACTIONS_INSET_CLASS,
  SIDEBAR_HOVER_ACTIONS_MOBILE_ALWAYS_VALUE,
  SIDEBAR_HOVER_ACTIONS_ROW_CLASS,
} from "./sidebar-hover-actions";
import {
  SIDEBAR_CONTROL_BUTTON_CLASS,
  SIDEBAR_ROW_ACCENT_STATE_CLASS,
  SIDEBAR_ROW_BASE_CLASS,
  SIDEBAR_ROW_GLYPH_SLOT_CLASS,
  SIDEBAR_ROW_INTERACTIVE_STATE_CLASS,
  SIDEBAR_ROW_OPEN_IN_SPLIT_STATE_CLASS,
  SIDEBAR_ROW_SELECTED_STATE_CLASS,
  SIDEBAR_STANDARD_ROW_PADDING_CLASS,
  SIDEBAR_STATUS_GLYPH_BOX_CLASS,
} from "./sidebar-row-classes";
import { toThreadActionTarget } from "./threadActionTarget";

const NO_HIDDEN_THREADS: readonly PluginSidebarThread[] = [];
const ARCHIVED_ROW_ACTION_KEYS = ["bb--core/archive"];

function getHoverActionsInsetStyle(actionCount: number, extra = 0): CSSProperties {
  return {
    "--bb-sidebar-hover-actions-inset": `calc(var(--spacing) * ${7.5 * actionCount + extra})`,
  } as CSSProperties;
}

function ThreadTrailingIndicator({ status, hideIdleDraftLabel }: { status: PluginThreadStatus; hideIdleDraftLabel: boolean }) {
  if (status.indicator === "none" && status.rowStatus === null) return null;
  return (
    <span data-sidebar-thread-trailing-indicator="" className={cn(SIDEBAR_ROW_GLYPH_SLOT_CLASS, SIDEBAR_STATUS_GLYPH_BOX_CLASS)}>
      <ThreadStatusGlyph indicator={status.indicator} rowStatus={status.rowStatus} hideIdleDraftLabel={hideIdleDraftLabel} />
    </span>
  );
}

function renderThreadActionsTrigger(props: PluginThreadActionsTriggerProps) {
  return (
    <Button
      {...props}
      type="button"
      variant="ghost"
      size="icon"
      className={cn(props.className, "rounded-md p-0", "data-[state=open]:bg-state-active data-[state=open]:text-foreground", SIDEBAR_CONTROL_BUTTON_CLASS)}
      aria-label="Thread actions"
      data-thread-actions-trigger=""
      onClick={(event) => {
        props.onClick?.(event);
        event.stopPropagation();
      }}
    >
      <Icon name="MoreHorizontal" className={COARSE_POINTER_ICON_SIZE_CLASS} />
    </Button>
  );
}

export const ThreadRow = memo(function ThreadRow({
  thread, hiddenThreads = NO_HIDDEN_THREADS, hiddenChildrenHaveDraft, provider, showRowMetadata,
  isActive, shortcutTarget, actionKeys, onCustomize, hasChildren = false, isCollapsed = false, onToggleCollapsed,
  foreign = false, homeKey, onJumpToHome, children,
}: {
  thread: PluginSidebarThread;
  children?: ReactNode;
  hiddenThreads?: readonly PluginSidebarThread[];
  hiddenChildrenHaveDraft: boolean;
  provider?: PluginProvidersState["providers"][number];
  showRowMetadata: boolean;
  isActive: boolean;
  shortcutTarget: boolean;
  actionKeys: readonly string[];
  onCustomize: () => void;
  hasChildren?: boolean;
  isCollapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** Marks the extra nested copy of a thread whose parent lives in another group. */
  foreign?: boolean;
  /** Home group key, set only on the native occurrence so a jump can find it. */
  homeKey?: string;
  onJumpToHome?: () => void;
}) {
  const navigate = useBbNavigate();
  const threadSubPath = workspaceThreadSubPath(thread.id);
  const [isDropdownActionsOpen, setIsDropdownActionsOpen] = useState(false);
  const [isContextActionsOpen, setIsContextActionsOpen] = useState(false);
  const isActionsOpen = isDropdownActionsOpen || isContextActionsOpen;
  const rowLinkRef = useRef<HTMLAnchorElement>(null);
  const rowShortcut = useSidebarThreadShortcut(thread.id);
  const shortcut = shortcutTarget ? rowShortcut : undefined;
  const rowStatus = useSidebarThreadRowStatus(thread.id);
  const { hasUnsubmittedDraft: hasComposerDraft } = useSidebarThreadDraft(thread.id);
  const trailingStatus = experimental_resolveThreadStatus({ thread, hiddenThreads, hasUnsubmittedDraft: hasComposerDraft || hiddenChildrenHaveDraft, rowStatus });
  const split = experimental_useSidebarThreadSplit(thread.id);
  const miniMap = split.layout?.panes ?? null;
  const labelTitle = thread.displayTitle;
  const linkLabel = hasComposerDraft ? `Open ${labelTitle} (unsubmitted draft)` : `Open ${labelTitle}`;
  const actionTarget = toThreadActionTarget(thread);
  const archived = thread.archivedAt !== null;
  const quickActions = experimental_useThreadActions(actionTarget, { keys: archived ? ARCHIVED_ROW_ACTION_KEYS : actionKeys });
  const isCompactViewport = useIsCompactViewport();
  const pendingMenuCustomize = useRef(false);
  const inline = [{
    key: "workspaces/customizeRowActions", group: experimental_THREAD_ACTION_GROUPS.settings,
    action: { label: "Customize actions", icon: "FilterHorizontal", run: () => {
      if (isCompactViewport) onCustomize();
      else pendingMenuCustomize.current = true;
    } },
  }];
  function handleActionsMenuCloseAutoFocus(event: Event) {
    if (!pendingMenuCustomize.current) return;
    pendingMenuCustomize.current = false;
    event.preventDefault();
    onCustomize();
  }
  const menu = <ThreadActionsMenu thread={actionTarget} trigger={renderThreadActionsTrigger} inline={inline}
    side="right" align="start" sideOffset={8} onOpenChange={setIsDropdownActionsOpen} onCloseAutoFocus={handleActionsMenuCloseAutoFocus} />;
  const actionsOpen = isActionsOpen ? "true" : undefined;

  return <li>
    <ThreadActionsContextMenu thread={actionTarget} inline={inline} onOpenChange={setIsContextActionsOpen} onCloseAutoFocus={handleActionsMenuCloseAutoFocus}>
      <div
        {...split.splitProps}
        data-sidebar-rename-row=""
        className={cn(
          SIDEBAR_HOVER_ACTIONS_ROW_CLASS, "group/thread-row cursor-pointer relative", SIDEBAR_ROW_BASE_CLASS,
          SIDEBAR_STANDARD_ROW_PADDING_CLASS, LIST_HOVER_TRANSITION, COARSE_POINTER_ROW_HEIGHT_CLASS,
          showRowMetadata && "h-auto min-h-[var(--bb-sidebar-row-height)] max-md:pointer-coarse:h-auto max-md:pointer-coarse:min-h-[var(--bb-sidebar-row-height-coarse)]",
          isActive ? SIDEBAR_ROW_SELECTED_STATE_CLASS : SIDEBAR_ROW_INTERACTIVE_STATE_CLASS,
          !isActive && miniMap && SIDEBAR_ROW_OPEN_IN_SPLIT_STATE_CLASS,
          !isActive && SIDEBAR_ROW_ACCENT_STATE_CLASS,
          !isActive && "has-[[data-thread-action][aria-expanded=true]]:bg-sidebar-accent",
          // A nested copy from another project is a pointer, not a home: keep it quiet.
          foreign && !isActive && "opacity-60",
        )}
        onClick={(event) => {
          if (event.target !== event.currentTarget && (!(event.target instanceof Element) ||
            !event.target.closest("[data-sidebar-thread-trailing], [data-thread-row-metadata]") || event.target.closest("a, button"))) return;
          rowLinkRef.current?.click();
        }}
      >
        <span className={cn(
          "relative flex min-w-0 flex-1 items-center gap-1.5 self-stretch",
          showRowMetadata && "flex-wrap content-center gap-y-0 py-1 has-[[data-thread-row-metadata][data-has-items]]:py-1.25 has-[[data-thread-row-metadata][data-has-items]]:[&_.bb-thread-title]:leading-4",
          !shortcut && SIDEBAR_HOVER_ACTIONS_INSET_CLASS,
        )} style={getHoverActionsInsetStyle(quickActions.length, onJumpToHome ? 7 : 0)}>
          <a
            ref={rowLinkRef}
            href={workspacePanelHref(threadSubPath)}
            draggable={false}
            data-sidebar-thread-shortcut-target={shortcutTarget ? "" : undefined}
            data-sidebar-thread-id={thread.id}
            data-sidebar-thread-home={homeKey}
            data-sidebar-rename-anchor=""
            aria-label={linkLabel}
            aria-current={isActive ? "page" : undefined}
            aria-keyshortcuts={shortcut?.ariaKeyshortcuts}
            className="absolute inset-0 rounded-md outline-none"
            onClick={(event) => {
              if (event.defaultPrevented || event.button !== 0 || event.altKey || event.shiftKey) return;
              if (event.metaKey || event.ctrlKey) {
                if (!split.isAvailable) return;
                event.preventDefault();
                navigate.toThread(thread.id, { split: true });
                return;
              }
              event.preventDefault();
              navigate.toPluginPanel("workspaces", { subPath: threadSubPath });
            }}
          />
          <span className={showRowMetadata ? "flex min-w-0 basis-full items-center gap-1.5 self-stretch" : "contents"}>
            <span className={cn(
              "pointer-events-none relative flex min-w-0 items-center self-stretch",
              // Standard layout: the title wrapper only grows when the row has no collapsible
              // children, so the chevron trails the name with the row's gap-1.5.
              !(hasChildren && onToggleCollapsed) && "flex-1",
            )}>
              {provider ? <Tooltip>
                <TooltipTrigger asChild>
                  <span data-sidebar-thread-provider={provider.id} role="img" aria-label={provider.displayName}
                    className="pointer-events-auto relative z-[31] flex size-4 shrink-0 items-center justify-center mr-2 text-muted-foreground"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      rowLinkRef.current?.click();
                    }}>
                    <ProviderIcon providerKind="agent" provider={provider} className="size-3.5" />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">{provider.displayName}</TooltipContent>
              </Tooltip> : null}
              <span className="bb-thread-title" title={labelTitle}><ThreadTitle threadId={thread.id} /></span>
            </span>
            {hasChildren && onToggleCollapsed ? <SidebarChildToggleChevron
              isCollapsed={isCollapsed}
              expandLabel={`Expand ${labelTitle} threads`}
              collapseLabel={`Collapse ${labelTitle} threads`}
              onToggle={onToggleCollapsed}
              revealOnHover={!isCollapsed} />
            : null}
          </span>
          {showRowMetadata ? <span className={cn("mt-px flex min-w-0 basis-full", provider !== undefined && "pl-6")}>
            <ThreadRowMetadata thread={thread} />
          </span> : null}
        </span>
        <span data-sidebar-thread-trailing="" className="flex shrink-0 items-center gap-0.5">
          {archived ? (
            <span className="relative flex items-center">
              <span className="hidden [@media(hover:none)]:inline-flex"><ThreadStatusGlyph indicator="none" archived /></span>
              <div data-sidebar-hover-actions-open={actionsOpen} data-sidebar-hover-actions-mobile={SIDEBAR_HOVER_ACTIONS_MOBILE_ALWAYS_VALUE}
                className={cn(SIDEBAR_HOVER_ACTIONS_CLASS, "absolute right-full z-10 [@media(hover:none)]:static")}>
                {menu}
              </div>
              <span className="relative z-10 pointer-events-auto [@media(hover:none)]:hidden"
                onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                <ThreadRowQuickActions entries={quickActions} className={SIDEBAR_CONTROL_BUTTON_CLASS} />
              </span>
            </span>
          ) : shortcut ? (
            <ShortcutPill shortcut={shortcut} />
          ) : (
            <span className={cn("flex shrink-0 items-center justify-end", COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS)}>
              <span className={cn("relative shrink-0 [@media(hover:none)]:flex [@media(hover:none)]:w-auto [@media(hover:none)]:items-center", COARSE_POINTER_ROW_ACTION_SIZE_CLASS)}>
                <span data-sidebar-hover-actions-open={actionsOpen} className={cn(SIDEBAR_HOVER_ACTIONS_FADE_CLASS,
                  "absolute inset-0 flex items-center justify-center [@media(hover:none)]:static [@media(hover:none)]:opacity-100")}>
                  {miniMap ? <span data-sidebar-thread-trailing-indicator="" className={cn(SIDEBAR_ROW_GLYPH_SLOT_CLASS, SIDEBAR_STATUS_GLYPH_BOX_CLASS)}>
                    <SplitPaneMiniMap slots={miniMap} label={`${labelTitle} — open in split${trailingStatus.label ? `; ${trailingStatus.label}` : ""}`} isWorking={trailingStatus.isWorking} />
                  </span> : <ThreadTrailingIndicator status={trailingStatus} hideIdleDraftLabel={hiddenThreads.length === 0 && trailingStatus.indicator === "draft"} />}
                </span>
                <div data-sidebar-hover-actions-open={actionsOpen} data-sidebar-hover-actions-mobile={SIDEBAR_HOVER_ACTIONS_MOBILE_ALWAYS_VALUE}
                  className={cn(SIDEBAR_HOVER_ACTIONS_CLASS, "absolute inset-y-0 right-0 z-10 flex items-center justify-end [@media(hover:none)]:static")}>
                  <SidebarRowControls primaryAction={<span className="contents [@media(hover:none)]:hidden">
                    <ThreadRowQuickActions entries={quickActions} className={SIDEBAR_CONTROL_BUTTON_CLASS} onMenuOpenChange={setIsDropdownActionsOpen} />
                  </span>}>
                    {menu}
                  </SidebarRowControls>
                </div>
              </span>
            </span>
          )}
          {/* Trailing the branch keeps the hover-actions overlay (anchored to the branch box) off the jump arrow.
              The button is not a flex container by default, so the inline SVG would sit on the text
              baseline and render above the middle of the 28px box; center it like every other icon button. */}
          {onJumpToHome ? (
            <button type="button" aria-label={`Show ${labelTitle} in its project`} title={`Show ${labelTitle} in its project`}
              onClick={(event) => { event.stopPropagation(); onJumpToHome(); }}
              className={cn(SIDEBAR_CONTROL_BUTTON_CLASS, "inline-flex items-center justify-center", "text-subtle-foreground hover:text-foreground")}>
              <Icon name="ArrowUpRight" className={COARSE_POINTER_ICON_SIZE_CLASS} />
            </button>
          ) : null}
        </span>
      </div>
    </ThreadActionsContextMenu>
    {children}
  </li>;
});
