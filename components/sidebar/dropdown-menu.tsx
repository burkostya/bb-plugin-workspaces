// Desktop subset of BB 0.50.1 shared-ui/dropdown-menu.tsx, used by quick-action choices.
import type { ComponentProps } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { usePortalScopeProps } from "../../lib/portal-scope";
import { cn } from "../../lib/utils";
import {
  blurActiveKeyboardInputBeforeOverlayOpen,
  getOverlayTriggerClassName,
  isLastInputKeyboard,
  preventOverlayTriggerSelection,
} from "../ui/overlay-trigger";
import { LIST_HOVER_TRANSITION } from "../ui/motion";

export const DropdownMenu = Menu.Root;

export function DropdownMenuTrigger({ className, ...props }: ComponentProps<typeof Menu.Trigger>) {
  return (
    <Menu.Trigger
      className={getOverlayTriggerClassName(className)}
      onMouseDown={(event) => {
        blurActiveKeyboardInputBeforeOverlayOpen();
        preventOverlayTriggerSelection(event);
      }}
      {...props}
    />
  );
}

export function DropdownMenuContent({ className, sideOffset = 4, ...props }: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        {...usePortalScopeProps()}
        sideOffset={sideOffset}
        onCloseAutoFocus={(event) => {
          const focusTaken = document.activeElement !== null && document.activeElement !== document.body;
          if (!isLastInputKeyboard() || focusTaken) event.preventDefault();
        }}
        className={cn(
          "z-50 min-w-28 overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
          className,
        )}
        {...props}
      />
    </Menu.Portal>
  );
}

export function DropdownMenuItem({ className, ...props }: ComponentProps<typeof Menu.Item>) {
  return <Menu.Item className={cn(
    "relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-[0.3125rem] text-xs outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&>[data-icon-root]]:size-4 [&>[data-icon-root]]:shrink-0",
    LIST_HOVER_TRANSITION,
    "focus:bg-state-hover focus:text-foreground",
    className,
  )} {...props} />;
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof Menu.Label>) {
  return <Menu.Label className={cn("px-2 py-[0.3125rem] text-xs font-medium text-muted-foreground", className)} {...props} />;
}

export function DropdownMenuSeparator(props: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator className="-mx-1 my-1 h-px bg-muted" {...props} />;
}
