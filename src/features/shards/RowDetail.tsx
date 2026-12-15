import type { ReactNode } from "react";
import { Calculator, ExternalLink, PanelRightOpen } from "lucide-react";
import { ButtonLink, KitButton } from "../../components/ui";
import { ShardDescription } from "../../components/ui/ShardDescription";
import { calculatorLink, shardPageLink } from "../links/shardLinks";
import { useShardSheet } from "../shard/sheetContext";
import type { ShardDescRecord } from "../../types/shardDescription";
import type { ShardWithDirectInfo } from "../../types/types";

// An opened row (NOTES "What's where"): the attribute's title, the lore in game colours + HOW TO HUNT; the facts (ID, Family,
// Type · Direct/Fuse, Default / Live); the row's Reset; Details (the shard sheet: the peek, a dialog on phones — the
// keyboard's way to what the name's peek shows), Shard page, Calculate.

export const RowDetail = ({
  shard,
  record,
  baseLabel,
  baseValue,
  reset,
}: {
  shard: ShardWithDirectInfo;
  record: ShardDescRecord | undefined;
  /** "Default" (rates) or "Live" (prices). */
  baseLabel: string;
  /** "850/h", "none · only from fusion", "25,348 coins", "…", "–". */
  baseValue: string;
  /** The row's "↺ Reset to 850/h" / "back to 850/h · Undo". */
  reset?: ReactNode;
}) => {
  const sheet = useShardSheet();
  return (
    <div data-row-body className="grid min-w-0 gap-x-8 gap-y-3 @min-[40rem]/shd:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0 text-body break-words whitespace-normal text-fg-body">
        {record?.title && <p className="mb-1 text-body font-medium text-fg">{record.title}</p>}
        <ShardDescription record={record} fallback="No description." />
      </div>
      <div className="min-w-0 space-y-2 text-secondary whitespace-normal">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          <dt className="text-fg-meta">ID</dt>
          <dd className="text-fg-body">{shard.id}</dd>
          <dt className="text-fg-meta">Family</dt>
          <dd className="text-fg-body">{shard.family}</dd>
          <dt className="text-fg-meta">Type</dt>
          <dd className="text-fg-body">
            {shard.type} · {shard.isDirect ? "Direct" : "Fuse"}
          </dd>
          <dt className="text-fg-meta">{baseLabel}</dt>
          <dd className="text-fg-body tabular-nums">{baseValue}</dd>
        </dl>
        {reset}
        <div className="flex flex-wrap gap-2 pt-1">
          {sheet.available && (
            <KitButton size="sm" aria-haspopup="dialog" className="pointer-coarse:h-11" onClick={(e) => sheet.openShard(shard.id, { anchor: e.currentTarget })}>
              <PanelRightOpen aria-hidden /> Details
            </KitButton>
          )}
          <ButtonLink to={shardPageLink(shard)} size="sm" className="pointer-coarse:h-11">
            <ExternalLink aria-hidden /> Shard page
          </ButtonLink>
          <ButtonLink to={calculatorLink(shard)} size="sm" className="pointer-coarse:h-11">
            <Calculator aria-hidden /> Calculate
          </ButtonLink>
        </div>
      </div>
    </div>
  );
};
