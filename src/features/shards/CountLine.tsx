import { useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { LinkButton } from "../../components/ui";
import { useYou } from "../profile";
import type { ShardWithDirectInfo } from "../../types/types";

// The line under the toolbar (NOTES "Count line"): "Base rates (shards/hour) · Showing 50 of 325 shards", the other modes'
// changes while Changed is on, today's market notice in price mode, and at the right "✓ Saved" once something was saved.

export const CountLine = ({
  unit,
  showing,
  also,
  notice,
  saved,
}: {
  unit: string;
  showing: string;
  also?: ReactNode;
  notice?: ReactNode;
  saved: ReactNode;
}) => (
  <div data-count-line className="flex min-h-7 flex-wrap items-center gap-x-4 gap-y-1">
    <p className="text-secondary text-fg-muted tabular-nums">
      {unit} · {showing}
    </p>
    {also}
    {notice && <p className="text-secondary text-fg-muted">{notice}</p>}
    <span className="ml-auto">{saved}</span>
  </div>
);

/**
 * "Saved" after the first edit of this visit (no Save button; brief): a polite status, then it stays. `short`: just "Saved"
 * (price mode, where the market notice already explains; phones).
 */
export const SavedNote = ({ short }: { short: boolean }) => {
  const rates = useYou((you) => you.customRates);
  const prices = useYou((you) => you.customPrices);
  const [first] = useState(() => ({ rates, prices }));
  const saved = rates !== first.rates || prices !== first.prices;
  return (
    <span role="status" data-saved-note className="inline-flex items-center gap-1 text-secondary whitespace-nowrap text-fg-muted">
      {saved && (
        <>
          <Check aria-hidden className="size-3.5 text-gain" /> {short ? "Saved" : "Saved · the Calculator and Profits use your numbers"}
        </>
      )}
    </span>
  );
};

/** `?shard=`: one shard shown (today's words), with "Show all shards". */
export const OnlyShardLine = ({ shard, onShowAll }: { shard: ShardWithDirectInfo; onShowAll: () => void }) => (
  <p data-only-shard className="flex flex-wrap items-center gap-x-1.5 text-secondary text-fg-muted">
    Showing only {shard.name}.
    <LinkButton onClick={onShowAll} className="pointer-coarse:min-h-11">
      Show all shards
    </LinkButton>
  </p>
);
