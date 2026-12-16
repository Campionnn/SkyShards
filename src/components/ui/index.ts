// The design-system kit (docs/design-system/components.md), ported from SkyShards Greenhouse.
export { cn, type ClassValue } from "./cn";
export { surface } from "./surface";
export { BodyPortal, Portal, PortalHost } from "./Portal";
export { useSlidingIndicator } from "./useSlidingIndicator";
export {
  Bone,
  ButtonLink,
  Checkbox,
  Divider,
  IconButton,
  Kbd,
  KitButton,
  KitInput,
  KitLabel,
  KitTextarea,
  Pill,
  Segmented,
  Spinner,
  Switch,
  TabPanel,
  Tabs,
  ToggleChip,
  type ButtonLinkProps,
  type ButtonSize,
  type ButtonVariant,
  type KitButtonProps,
  type KitFieldProps,
  type SegmentOption,
  type TabItem,
  type Tone,
} from "./kit";
export { Card, DisclosureCard, Fact, LinkButton, type CardProps } from "./Card";
export { InfoHint } from "./InfoHint";
export { Callout, type CalloutProps, type CalloutTone } from "./Callout";
export { KitTooltip, type KitTooltipProps } from "./Hint";
export { Dropdown, MenuItem, MenuLabel, MenuSeparator, Popover, type PopoverProps } from "./Popover";
export { ContextMenuProvider } from "./ContextMenu";
export { useContextMenu, type ContextMenuEntry, type ContextMenuItem } from "./contextMenuContext";
export { DialogFrame, ModalDialog } from "./ModalDialog";
// Tool pages (the Calculator revamp, P5): layout, phone bar, states.
export { StickyRail, ToolLayout, type StickyRailProps, type ToolLayoutProps } from "./ToolLayout";
export { TOOL_LAYOUT_THREE_REM, TOOL_LAYOUT_TWO_REM, toolLayoutModeOf, useToolLayoutMode, type ToolLayoutMode } from "./toolLayoutMode";
export { MobileActionBar, type MobileActionBarProps } from "./MobileActionBar";
export { BottomSheet, type BottomSheetProps } from "./BottomSheet";
export { EmptyState, ErrorState, ProgressLine, type EmptyStateProps, type ErrorStateProps, type ProgressLineProps } from "./States";
// Settings and fields.
export { SettingRow, SettingSwitchRow, type SettingRowProps, type SettingSwitchRowProps } from "./SettingRow";
export { NumberField, type NumberFieldProps } from "./NumberField";
export {
  clampNumber,
  finishNumberEdit,
  formatNumberText,
  parseNumberText,
  readNumberEdit,
  readNumberText,
  refusalText,
  valueText,
  type NumberEditRead,
  type NumberEditRules,
  type NumberFormat,
  type NumberRules,
  type NumberTextRead,
} from "./numberText";
export { Combobox, type ComboboxProps } from "./Combobox";
export { PillButton, type PillButtonProps } from "./PillButton";
// Results.
export { KpiStrip, type KpiItem, type KpiStripProps, type KpiTone } from "./KpiStrip";
// Trees, rows, chips.
export { RecipeEquation, type RecipeEquationProps } from "./RecipeEquation";
export { rovingKeyAction, rovingStop, useRovingFocus, type RovingAction, type RovingFocusOptions, type RovingItemProps, type RovingTree } from "./rovingFocus";
export {
  ChipButton,
  EditableValueButton,
  ListRowButton,
  RemovableChip,
  type ChipButtonProps,
  type ChipTone,
  type EditableValueButtonProps,
  type ListRowButtonProps,
  type RemovableChipProps,
} from "./RowButtons";
// Tables (the Profits revamp, P6.4): the data table, its phone list, the Columns and sort menus, the paging footer.
export { DataTable, PagingFooter, type DataTableProps, type PagingFooterProps } from "./DataTable";
export { DataList, type DataListProps } from "./DataList";
export { ColumnsMenu, type ColumnsMenuProps } from "./ColumnsMenu";
export { SortMenu, type SortMenuProps } from "./SortMenu";
export {
  ariaSortOf,
  DATA_PAGE_SIZE,
  FLEX_COLUMN_MIN,
  fixedTableMinWidth,
  isColumnLocked,
  moveColumnBy,
  moveColumnId,
  nextSort,
  pagingActions,
  shownColumns,
  sortArrow,
  sortMenuLabel,
  type DataColumn,
  type DataColumnInfo,
  type DataListRowParts,
  type DataSort,
  type DataSortDirection,
} from "./dataTableRules";

// Content pages (S7: Guide, About, Privacy, Not found): the page header, Markdown-doc prose, the contents, the copy field.
export { PageHeader, type PageHeaderProps } from "./PageHeader";
export { Prose, ProseHeading, type ProseHeadingProps, type ProseProps } from "./Prose";
export { PROSE_CODE, PROSE_EXTERNAL, PROSE_LINK, PROSE_MAX_W, PROSE_SECTION } from "./proseStyles";
export { externalHref, formatDay, inlineText, keepUnits, linkKind, type DocHeading, type DocList, type LinkKind } from "./proseText";
export { ContentsBar, ContentsRail, type ContentsBarProps, type ContentsProps } from "./Contents";
export { centerCurrent, isPlainClick, keepCurrentInView, useHeadingSpy, useLanding, type HeadingSpy } from "./headingSpy";
export { ContentLayout, type ContentLayoutProps } from "./ContentLayout";
export { CopyField, type CopyFieldProps } from "./CopyField";
export { COPIED_MS, selectText, useCopied } from "./copied";

export { ToastProvider } from "./Toast";
export { useToast, type ToastAction } from "./toastContext";

// Legacy (docs/design-system/components.md "Legacy components"): don't use in new UI. They stay
// until every caller is migrated; the design guard keeps them in PENDING.
/** @deprecated use `InfoHint` (explanations), `KitTooltip` (name + shortcut) or a native `title`. */
export { Tooltip } from "./Tooltip";
