import { ArrowRight, BookOpen } from "lucide-react";
import { ButtonLink, KitButton, LinkButton } from "../../../components/ui";
import type { TableId } from "../../../components/profit/profitSettings";
import type { Loaded } from "../../../components/profit/types";
import { CHAIN_BATCH_SIZE, type ChainRow } from "../../../services";
import { calculatorLink, recipesLink } from "../../links/shardLinks";
import { ShardLabel } from "../../shard/ShardLabel";
import { useProfits, type AnyRow } from "../context";
import { BestPath } from "./BestPath";
import { BookLine } from "./BookLine";
import { Facts } from "./Facts";
import { groupColumns, rowShards } from "./groups";
import { NameLine } from "./NameLine";

// What an opened row shows (P6.4, the approved mockup's detail): the row's name with live ShardLabels (NameLine), the
// actions (Calculate · Recipes · Show order book for each shard of the row; Fusions → One fusion: "Best path for
// <Result> →"), the main shard's order book in one line, the row's numbers as facts grouped Price · Profit · Market · Time
// (Inventory: Value), and for Fusions → Best path the Fusion Tree beside the Shopping list. The body lays itself out by its
// own width (container `detail`): 320 px (phone, stacked) to 1,456 px.

/** Phones: real 44 px buttons (the rows of them wrap; grown hit areas would overlap). */
const TOUCH = "pointer-coarse:h-11";

/** "Show order book" for the row's only shard, or one button per shard named by its label (L44). */
const BookButtons = ({ loaded, ids, openBook }: { loaded: Loaded; ids: string[]; openBook: (id: string) => void }) => {
  if (ids.length === 1)
    return (
      <KitButton onClick={() => openBook(ids[0])} className={TOUCH} aria-label={`Show order book: ${loaded.data.shards[ids[0]]?.name ?? ids[0]}`}>
        <BookOpen aria-hidden />
        Show order book
      </KitButton>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
      <span className="text-secondary text-fg-muted">Show order book</span>
      {ids.map((id) => {
        const shard = loaded.data.shards[id];
        if (!shard) return null;
        return (
          <KitButton key={id} onClick={() => openBook(id)} className={TOUCH} aria-label={`Show order book: ${shard.name}`}>
            <BookOpen aria-hidden />
            <ShardLabel shard={shard} size="s" interactive={false} />
          </KitButton>
        );
      })}
    </span>
  );
};

export const RowDetail = ({ table, row }: { table: TableId; row: AnyRow }) => {
  const { market, columnsOf, openBook, setFusionsView, setFocus, setOpenKey } = useProfits();
  const loaded = market.loaded;
  if (!loaded) return null;
  const groups = groupColumns(table, columnsOf(table).ordered);
  const { main, books } = rowShards(table, row);
  const shard = loaded.data.shards[main];
  const chain = table === "chains" ? (row as ChainRow) : null;

  const showBestPath = () => {
    if (!shard) return;
    // Fusions → Best path with the result focused (shown by name even when Only profitable / Max spread / Min. volume would
    // hide it; owner, gate 3) and its row open (the chains rowKey is the result's id). The player's own search is left
    // alone, so One fusion shows what it showed before once the focus is left (verifier P2).
    setFusionsView("path");
    setFocus(main);
    setOpenKey(main);
  };

  return (
    <div className="@container/detail min-w-0 space-y-3 text-body whitespace-normal">
      <div className="space-y-2">
        <NameLine table={table} row={row} loaded={loaded} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {shard && (
            <span className="inline-flex items-center gap-1.5">
              <ButtonLink to={calculatorLink(shard, chain ? CHAIN_BATCH_SIZE : undefined)} aria-label={`Calculate ${shard.name}`} className={TOUCH}>
                Calculate
              </ButtonLink>
              <ButtonLink to={recipesLink(shard)} aria-label={`Recipes for ${shard.name}`} className={TOUCH}>
                Recipes
              </ButtonLink>
            </span>
          )}
          <BookButtons loaded={loaded} ids={books} openBook={openBook} />
          {table === "fusions" && shard && (
            <LinkButton onClick={showBestPath} className="inline-flex items-center gap-1 pointer-coarse:min-h-11 @min-[44rem]/detail:ml-auto">
              Best path for {shard.name}
              <ArrowRight aria-hidden className="size-3.5" />
            </LinkButton>
          )}
        </div>
        <BookLine
          book={loaded.orderBooks[main]}
          name={books.length > 1 && shard ? <ShardLabel shard={shard} size="s" interactive={false} className="text-secondary" /> : undefined}
        />
      </div>
      <Facts groups={groups} row={row} className="border-t border-line pt-3" />
      {chain && (
        <div className="border-t border-line pt-3">
          <BestPath row={chain} loaded={loaded} settings={market.marketSettings} openBook={openBook} />
        </div>
      )}
    </div>
  );
};
