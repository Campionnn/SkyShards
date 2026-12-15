import { Link } from "react-router-dom";
import { cn } from "../../components/ui";
import { SegmentText } from "../../components/ui/ShardDescription";
import { shardPageLink } from "../links/shardLinks";
import { ShardLabel } from "../shard/ShardLabel";
import type { ShardDescRecord } from "../../types/shardDescription";
import type { ShardWithDirectInfo } from "../../types/types";
import { familyShort } from "./model";
import { effectSegments, effectTitle, LEVEL_RANGE } from "./perk";

// A row's name cell: the shard's label (its peek, its menu) + its id as a real link to its page (crawlable, judge P1-6),
// both mouse shortcuts out of the Tab order (a row is ≤ 3 stops: the chevron, the field, ↺; the keyboard reaches the same
// through the opened row), and under them the effect line.

/**
 * "Nature Elemental I → X · Grants 2→20 ♥ Health." in game colours, the attribute's name muted (it doesn't compete with the
 * shard's name): one truncated line on desktop; on phones "I → X · Grants 2→20 ♥ Health." in up to two lines, so the stat
 * always shows (the name is in the opened row). `title` = the whole line.
 */
const EffectLine = ({ record, twoLines }: { record: ShardDescRecord | undefined; twoLines: boolean }) => {
  if (!record) return null;
  return (
    <span
      data-effect-line
      title={effectTitle(record)}
      className={cn("block max-w-full pl-6.5 text-meta text-fg-meta", twoLines ? "line-clamp-2 whitespace-normal" : "truncate")}
    >
      {!twoLines && <span className="text-fg-muted">{record.title} </span>}
      {LEVEL_RANGE} · <SegmentText segments={effectSegments(record.description)} />
    </span>
  );
};

export const NameCell = ({
  shard,
  record,
  idLink = true,
  twoLines = false,
}: {
  shard: ShardWithDirectInfo;
  record: ShardDescRecord | undefined;
  /** The id as a link after the name (desktop); phones show it in the facts line. */
  idLink?: boolean;
  /** The effect line may take two lines (phones). */
  twoLines?: boolean;
}) => (
  <span className="flex min-w-0 flex-1 flex-col items-start">
    <span className="flex max-w-full min-w-0 items-center gap-2">
      <ShardLabel shard={shard} size="m" truncate tabIndex={-1} />
      {idLink && (
        <Link
          to={shardPageLink(shard)}
          tabIndex={-1}
          aria-label={`${shard.name} shard page (${shard.id})`}
          className="hit-area focus-ring shrink-0 rounded-inner text-meta text-fg-meta tabular-nums underline-offset-2 transition-colors duration-(--duration-hover) hover:text-fg-body hover:underline"
        >
          {shard.id}
        </Link>
      )}
    </span>
    <EffectLine record={record} twoLines={twoLines} />
  </span>
);

/** A Family cell: the name without the word "Family", up to two lines (the row keeps its 45 px); the whole name as title. */
export const FamilyText = ({ family }: { family: string }) => (
  <span title={family} className="line-clamp-2 text-body leading-tight whitespace-normal text-fg-muted">
    {familyShort(family)}
  </span>
);

/** A plain muted cell (Rarity, Type, Direct/Fuse). */
export const MutedText = ({ text }: { text: string }) => (
  <span title={text} className="block truncate text-fg-muted">
    {text}
  </span>
);
