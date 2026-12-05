// The design-system kit (docs/design-system/components.md), ported from SkyShards Greenhouse.
export { cn, type ClassValue } from "./cn";
export { surface } from "./surface";
export { BodyPortal, Portal, PortalHost } from "./Portal";
export { useSlidingIndicator } from "./useSlidingIndicator";
export {
  Bone,
  ButtonLink,
  Divider,
  IconButton,
  Kbd,
  KitButton,
  KitInput,
  KitLabel,
  KitTextarea,
  Pill,
  Segmented,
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
export { KitTooltip, type KitTooltipProps } from "./Hint";
export { Dropdown, MenuItem, MenuLabel, MenuSeparator, Popover, type PopoverProps } from "./Popover";
export { ContextMenuProvider } from "./ContextMenu";
export { useContextMenu, type ContextMenuEntry } from "./contextMenuContext";
export { DialogFrame, ModalDialog } from "./ModalDialog";

// Toasts: the legacy stack until the go-live batch swaps in the kit one (KitToast.tsx +
// kitToastContext.ts, staged, not exported). The useToast() call API stays the same.
/** @deprecated legacy stack (top-right, 2.5s); replaced in place by the kit toast (KitToast.tsx) in the go-live batch. */
export { ToastProvider } from "./Toast";
export { useToast } from "./toastContext";

// Legacy (docs/design-system/components.md "Legacy components"): don't use in new UI. They stay
// until every caller is migrated; the design guard keeps them in PENDING.
/** @deprecated use `ModalDialog` + `DialogFrame`. */
export { Modal } from "./Modal";
/** @deprecated use `InfoHint` (explanations), `KitTooltip` (name + shortcut) or a native `title`. */
export { Tooltip } from "./Tooltip";
/** @deprecated use `Switch` (with an accessible `label`). */
export { ToggleSwitch } from "./ToggleSwitch";
/** @deprecated use `Pill`. */
export { RecipeCountBadge } from "./RecipeCountBadge";
/** @deprecated use `Fact` / the planned `KpiStrip`. */
export { SummaryCard } from "./SummaryCard";
/** @deprecated use the planned `ShardLabel` / `ItemChip`. */
export { MaterialItem } from "./MaterialItem";
/** @deprecated use the planned `ShardLabel` / `ItemChip`. */
export { ShardDisplay } from "./ShardDisplay";
/** @deprecated use the planned `ShardLabel` / `ItemChip`. */
export { ShardChip } from "./ShardChip";
