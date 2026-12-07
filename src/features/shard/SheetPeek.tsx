import { useEffect, useRef, type ReactNode } from "react";
import { ArrowRight, X } from "lucide-react";
import { Bone, IconButton, KitButton } from "../../components/ui/kit";
import { Popover } from "../../components/ui/Popover";
import { PortalHost } from "../../components/ui/Portal";
import { ShardDescription } from "../../components/ui/ShardDescription";
import { formatLargeNumber } from "../../utilities/format";
import { fmtHours, fmtRate } from "./sheetFormat";
import type { ShardIndex } from "./sheetHooks";
import { LoreList, SheetActions, SheetTitle, SheetTitleSkeleton, SheetUnknown } from "./SheetParts";
import type { ShardSheetData } from "./useShardSheetData";

/** "How to get it" lines the peek shows before "+N more ways in All details". */
const PEEK_LINES = 2;

/**
 * The peek (direction C): a card at the shard name that was clicked, on wide screens. Header, description, the first
 * "How to get it" lines, one fact for the profile, the four actions and "All details". First focus is Calculate;
 * Escape or an outside press closes it and focus goes back to the name, which is tinted while the peek is open.
 */
export const SheetPeek = ({
  data,
  index,
  anchor,
  onClose,
  onAllDetails,
}: {
  data: ShardSheetData;
  index: ShardIndex;
  anchor: HTMLElement;
  onClose: () => void;
  onAllDetails: () => void;
}) => {
  useEffect(() => {
    if (anchor.getAttribute("aria-haspopup") !== "dialog") return;
    anchor.setAttribute("aria-expanded", "true");
    return () => anchor.removeAttribute("aria-expanded");
  }, [anchor]);
  const name = data.header?.shard.name ?? "Shard";
  const closeButton = (
    <IconButton aria-label="Close" title="Close (Esc)" onClick={onClose} className="pointer-coarse:size-11">
      <X />
    </IconButton>
  );
  // A name inside a modal dialog (the order book, Alternatives): the peek renders in that dialog, or the top layer
  // would cover it (and Escape would close the dialog instead of the peek).
  const host = anchor.closest("dialog[open]");
  return (
    <PortalHost container={host}>
      <Popover anchor={anchor} open onClose={onClose} label={`${name} summary`} width={360} className="p-3">
        {data.status === "unknown" ? (
          <SheetUnknown query={data.query ?? ""} index={index} />
        ) : data.status === "failed" ? (
          <p role="alert" className="text-body text-fg-body">
            The shard data didn’t load. Reload the page to try again.
          </p>
        ) : data.status === "loading" || !data.header || !data.links ? (
          <PeekSkeleton closeButton={closeButton} />
        ) : (
          <PeekBody key={data.shardId} data={data} index={index} closeButton={closeButton} onAllDetails={onAllDetails} />
        )}
      </Popover>
    </PortalHost>
  );
};

/**
 * The peek while the shard data loads, the size of a loaded one: the popover is placed (and flipped above the name or
 * not) once, when it opens.
 */
const PeekSkeleton = ({ closeButton }: { closeButton: ReactNode }) => (
  <div className="space-y-2.5" role="status" aria-label="Loading the shard">
    <SheetTitleSkeleton headingId="shard-peek-title" compact actions={closeButton} />
    <div className="animate-pulse space-y-2.5 motion-reduce:animate-none">
      <div className="space-y-1.5">
        <Bone className="h-3 w-full" />
        <Bone className="h-3 w-2/3" />
      </div>
      <div className="space-y-1.5">
        <Bone className="h-3 w-5/6" />
        <Bone className="h-3 w-1/2" />
      </div>
      <Bone className="h-7 w-full" />
      <div className="grid grid-cols-4 gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <Bone key={i} className="h-12 rounded-control" />
        ))}
      </div>
      <Bone className="mx-auto h-7 w-24" />
    </div>
  </div>
);

const PeekFact = ({ label, children }: { label: string; children: ReactNode }) => (
  <dl className="flex min-w-0 items-baseline justify-between gap-3 border-y border-line py-1.5">
    <dt className="shrink-0 text-secondary text-fg-meta">{label}</dt>
    <dd className="min-w-0 truncate text-right text-secondary tabular-nums text-fg-body">{children}</dd>
  </dl>
);

/** One fact for the profile (critique P1-5): Ironman your rate, or the fastest way by fusion; Normal the Bazaar's buy / sell. */
const Fact = ({ data }: { data: ShardSheetData }) => {
  const { rate, recipes, market } = data;
  if (data.profile === "ironman") {
    if (rate?.kind === "rate" && rate.rate > 0)
      return (
        <PeekFact label="Your rate">
          <span className="font-medium text-fg">{fmtRate(rate.rate)}/hr</span> · <span className="text-time">{fmtHours(rate.hoursPerShard)}</span> per shard
          {rate.custom && <span className="text-fg-meta"> · custom</span>}
        </PeekFact>
      );
    if (!rate || recipes?.ranking.status === "loading")
      return (
        <PeekFact label="Your rate">
          <Bone className="inline-block h-3 w-28 align-middle" />
        </PeekFact>
      );
    const best = recipes?.ranking.status === "ready" ? recipes.ranking.ranking.options[0] : undefined;
    if (best?.recipe && Number.isFinite(best.unitCost))
      return (
        <PeekFact label="Fastest way">
          <span className="text-time">{fmtHours(best.unitCost)}</span> per shard, by fusion
        </PeekFact>
      );
    return null;
  }
  const coins = (v: number | null) => <span className="text-coin">{v !== null ? formatLargeNumber(v) : "–"}</span>;
  return (
    <PeekFact label="Bazaar">
      {market.status === "ready" && market.summary ? (
        <>
          buy {coins(market.summary.instantBuy)} · sell {coins(market.summary.instantSell)}
        </>
      ) : market.status === "failed" ? (
        "unavailable"
      ) : market.status === "loading" ? (
        <Bone className="inline-block h-3 w-28 align-middle" />
      ) : (
        "not sold"
      )}
    </PeekFact>
  );
};

const PeekBody = ({
  data,
  index,
  closeButton,
  onAllDetails,
}: {
  data: ShardSheetData;
  index: ShardIndex;
  closeButton: ReactNode;
  onAllDetails: () => void;
}) => {
  const box = useRef<HTMLDivElement>(null);
  // The popover gives first focus to Calculate when it opens with the shard ready; when the shard arrived later (the
  // first open loads the data), focus is still on the card itself: move it on.
  useEffect(() => {
    const panel = box.current?.closest<HTMLElement>('[role="dialog"]');
    const active = document.activeElement;
    if (panel && (active === panel || active === document.body)) box.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  }, []);
  const { header, overview, links, yours, shardId } = data;
  if (!header || !links || !shardId) return null;
  const lines = overview?.howToGet ?? [];
  return (
    <div ref={box} className="space-y-2.5">
      <SheetTitle header={header} headingId="shard-peek-title" compact actions={closeButton} />
      {overview?.description && (
        <div className="line-clamp-3 text-secondary text-fg-body">
          <ShardDescription record={overview.description} showHowToHunt={false} />
        </div>
      )}
      {lines.length > 0 && (
        <div>
          <LoreList lines={lines} index={index} currentId={shardId} interactive={false} max={PEEK_LINES} />
          {lines.length > PEEK_LINES && <p className="mt-0.5 pl-4 text-meta text-fg-meta">+{lines.length - PEEK_LINES} more ways in All details</p>}
        </div>
      )}
      <Fact data={data} />
      <SheetActions links={links} yours={yours} autoFocus />
      <KitButton variant="ghost" className="w-full pointer-coarse:h-11" onClick={onAllDetails}>
        All details
        <ArrowRight aria-hidden />
      </KitButton>
    </div>
  );
};
