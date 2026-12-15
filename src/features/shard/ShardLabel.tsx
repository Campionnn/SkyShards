import { useContextMenu } from "../../components/ui/contextMenuContext";
import { cn } from "../../components/ui/cn";
import type { Shard } from "../../types/types";
import { shardIconUrl } from "../../utilities/shardIcon";
import { LABEL_SIZES, quantityText, rarityText, useShardMenu, type LabelShard, type LabelSize } from "./labelParts";
import { useShardSheet } from "./sheetContext";

interface LabelOptions {
  /** s: tables, dense rows · m (default): trees, lists, recipes · l: card and grid headers. */
  size?: LabelSize;
  /** Shown before the icon: a number as "24x" (tabular), a string as given. */
  quantity?: number | string | null;
  /**
   * true (default): a button. Click, Enter or Space opens the shard's peek (the dialog on phones); right-click or
   * Shift+F10 opens its menu. false: plain text, for pickers where the whole row selects.
   */
  interactive?: boolean;
  /** Cut a long name with an ellipsis (repeated rows); the full name is the tooltip. Otherwise it never wraps (unless `wrap`). */
  truncate?: boolean;
  /** Let a long name wrap between words in a narrow column (the icon stays centred beside it); ignored with `truncate`. */
  wrap?: boolean;
  /** false: no icon (the caller draws its own). */
  icon?: boolean;
  /** The button's tabIndex: -1 where the row is the keyboard's way in (the Shards rows: the chevron → Details / the shard
   *  menu), so the name stays a mouse shortcut and not one more Tab stop. Default: a Tab stop. */
  tabIndex?: number;
  className?: string;
  /**
   * Legacy callers only; revamped UI uses `size`. Classes merged after the size's (so they win), for pages that keep
   * their exact type until their own revamp (owner: the sheet is wired into today's pages without restyling them),
   * e.g. `{ name: "text-xs lg:text-sm xl:text-base", icon: "size-5" }`. `root` = `className`.
   */
  classNames?: { root?: string; icon?: string; name?: string; quantity?: string };
}

export type ShardLabelProps = LabelOptions &
  (
    | { shard: LabelShard; shardId?: undefined; shards?: undefined }
    /** By id, looked up in `shards` (Data.shards, fusion-data's shards or any id-keyed record). */
    | { shardId: string; shards: Readonly<Record<string, Pick<Shard, "name" | "rarity">>>; shard?: undefined }
  );

const lookUp = (props: ShardLabelProps): LabelShard | null => {
  if (props.shard) return props.shard;
  const found = Object.hasOwn(props.shards, props.shardId) ? props.shards[props.shardId] : undefined;
  return found ? { id: props.shardId, name: found.name, rarity: found.rarity } : null;
};

/**
 * A shard's name wherever it is shown (connected-site S-LABEL): its icon and its name in the rarity colour, as today's
 * chips look, and a way into everything about the shard (the ShardSheet). Outside a ShardSheetProvider a click does
 * nothing; outside a ContextMenuProvider the browser's own menu shows.
 */
export const ShardLabel = (props: ShardLabelProps) => {
  const { size = "m", quantity, interactive = true, truncate = false, wrap = false, icon = true, tabIndex, classNames } = props;
  const className = cn(props.className, classNames?.root);
  const sheet = useShardSheet();
  const openMenu = useContextMenu();
  const menu = useShardMenu();
  const shard = lookUp(props);
  if (!shard) return <span className={cn("text-fg-meta", LABEL_SIZES[size].text, classNames?.name, className)}>{props.shardId}</span>;

  const s = LABEL_SIZES[size];
  const qty = quantityText(quantity);
  const title = truncate ? shard.name : undefined;
  const body = (
    <>
      {qty !== null && <span className={cn("shrink-0 tabular-nums text-fg-muted", s.quantity, classNames?.quantity)}>{qty}</span>}
      {icon && <img src={shardIconUrl(shard.id)} alt="" loading="lazy" draggable={false} className={cn("shrink-0 object-contain", s.icon, classNames?.icon)} />}
      <span className={cn(s.text, rarityText(shard.rarity), truncate ? "min-w-0 truncate" : wrap ? "min-w-0" : "whitespace-nowrap", classNames?.name)}>
        {shard.name}
      </span>
    </>
  );
  const layout = cn("inline-flex max-w-full items-center align-middle", s.gap, (truncate || wrap) && "min-w-0");

  if (!interactive)
    return (
      <span data-shard-label={shard.id} title={title} className={cn(layout, className)}>
        {body}
      </span>
    );
  return (
    <button
      type="button"
      data-shard-label={shard.id}
      aria-haspopup="dialog"
      // The visible text first (label in name), then what pressing it does.
      aria-label={`${qty !== null ? `${qty} ` : ""}${shard.name}, details`}
      title={title}
      tabIndex={tabIndex}
      onClick={(e) => sheet.openShard(shard.id, { anchor: e.currentTarget })}
      onContextMenu={(e) => openMenu(e, menu(shard, e.currentTarget))}
      className={cn(
        layout,
        // The box is exactly the content (a parent that sizes to it, or truncation, never loses pixels to it); the hover
        // fill is a layer behind it reaching 4px past the text. Tinted while its peek is open.
        "hit-area isolate cursor-pointer rounded-inner text-left focus-ring",
        "before:absolute before:inset-y-0 before:-inset-x-1 before:-z-10 before:rounded-inner before:transition-colors before:duration-(--duration-hover) hover:before:bg-surface-hover aria-expanded:before:bg-select/15",
        className,
      )}
    >
      {body}
    </button>
  );
};
