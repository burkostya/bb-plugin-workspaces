// Row and control classes from BB 0.50.1 shared-ui/sidebar-row-classes.ts.
import { COARSE_POINTER_ROW_ACTION_SIZE_CLASS } from "../ui/coarse-pointer-sizing";
import { SIDEBAR_HOVER_ACTIONS_GAP_CLASS } from "./sidebar-hover-actions";

export const SIDEBAR_ROW_BASE_CLASS =
  "flex w-full items-center gap-2 rounded-md pr-0 text-sm transition-colors";
export const SIDEBAR_ROW_GLYPH_SLOT_CLASS =
  "inline-flex shrink-0 items-center justify-center text-subtle-foreground";
export const SIDEBAR_STATUS_GLYPH_BOX_CLASS = "h-4 w-4";
export const SIDEBAR_STANDARD_ROW_PADDING_CLASS = "pl-2";
export const SIDEBAR_ROW_TEXT_CLASS = "text-sidebar-foreground";

export const SIDEBAR_CONTROL_TONE_CLASS =
  "text-subtle-foreground hover:text-muted-foreground data-[state=open]:text-muted-foreground";
export const SIDEBAR_CONTROL_STATE_CLASS = `${SIDEBAR_CONTROL_TONE_CLASS} hover:bg-state-hover active:bg-state-active data-[state=open]:bg-state-active data-[state=open]:hover:bg-state-active`;
const SIDEBAR_CONTROL_BUTTON_BASE_CLASS = `${SIDEBAR_CONTROL_STATE_CLASS} relative m-0 shrink-0 cursor-pointer rounded-md p-0 outline-none`;
export const SIDEBAR_CONTROL_BUTTON_CLASS = `${COARSE_POINTER_ROW_ACTION_SIZE_CLASS} ${SIDEBAR_CONTROL_BUTTON_BASE_CLASS}`;
export const SIDEBAR_CONTROL_PRIMARY_BUTTON_CLASS = `h-7 w-7 max-md:pointer-coarse:h-9 max-md:pointer-coarse:w-8 ${SIDEBAR_CONTROL_BUTTON_BASE_CLASS}`;
export const SIDEBAR_CONTROL_PAIR_GAP_CLASS = `${SIDEBAR_HOVER_ACTIONS_GAP_CLASS} max-md:pointer-coarse:gap-0`;

export const SIDEBAR_ROW_INTERACTIVE_STATE_CLASS = `cursor-pointer ${SIDEBAR_ROW_TEXT_CLASS} hover:bg-sidebar-accent hover:text-sidebar-accent-foreground`;
export const SIDEBAR_ROW_ACCENT_STATE_CLASS =
  "bb-sidebar-accent-row has-[[data-state=open]]:bg-sidebar-accent has-[[data-sidebar-rename-anchor]:focus-visible]:bg-sidebar-accent";
export const SIDEBAR_ROW_SELECTED_STATE_CLASS = `bg-state-active bb-sidebar-selected-row ${SIDEBAR_ROW_TEXT_CLASS}`;
export const SIDEBAR_ROW_OPEN_IN_SPLIT_STATE_CLASS = "bb-sidebar-open-in-split-row";
