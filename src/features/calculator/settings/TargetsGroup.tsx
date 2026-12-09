import { useMemo, useState } from "react";
import { Layers, Pencil, Plus, Search, X } from "lucide-react";
import { cn, IconButton, InfoHint, KitButton, KitLabel, KitTooltip, LinkButton, NumberField, Pill } from "../../../components/ui";
import { MultiSelectShardModal } from "../../../components/modals/MultiSelectShardModal";
import type { Shard } from "../../../types/types";
import { MAX_TARGET_QUANTITY } from "../../../utilities";
import { ShardLabel } from "../../shard/ShardLabel";
import { useCalculator } from "../context";
import { isSingleOnly, type Target } from "../targets";
import { ShardSearch } from "./ShardSearch";

// TARGET SHARD(S) (mockup-spec §2.3, decisions 8/9/14/18): one row per target (name = its change picker · quantity · Max ·
// remove), "Add a shard" with the browse button (today's "Select Shards" dialog: its "Show Materials" sets the list),
// "Add all unfinished (N)" when attributes are known, "Clear all" with 2+ targets. Every edit goes through the shell's
// `targetActions` (Undo toasts: "Removed Tiamat", "Removed 3 targets", "Replaced …"). "Multi-Shard Mode" is gone: the list
// holds 1…N.

const focusLater = (find: () => HTMLElement | null | undefined) => requestAnimationFrame(() => find()?.focus({ preventScroll: true }));

/** Text links grow to 44 px rows on touch screens. */
const TOUCH_LINK = "pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center";

/**
 * One target. Its name is the change picker (critique P1: changing the target is one action, like today's single search
 * box): a click, Enter or typing on it turns it into the search, and a pick replaces this row at remaining-to-max; Escape
 * or leaving it puts the row back. Remove has an Undo toast.
 */
const TargetRow = ({ target, shard, listed }: { target: Target; shard: Shard; listed: ReadonlySet<string> }) => {
  const { targetActions } = useCalculator();
  const [editing, setEditing] = useState<{ initial: string } | null>(null);
  const max = targetActions.maxQuantity(shard.id);
  const changeButton = () => document.querySelector<HTMLElement>(`[data-target-change="${CSS.escape(shard.id)}"]`);

  if (editing)
    return (
      <li data-target-row={shard.id} className="flex min-w-0">
        <ShardSearch
          autoFocus
          label={`Change ${shard.name}`}
          placeholder={shard.name}
          initialQuery={editing.initial}
          icon={<Search />}
          skip={listed}
          onPick={(next) => {
            targetActions.change(shard.id, next.id);
            setEditing(null);
            focusLater(() => document.querySelector<HTMLElement>(`[data-target-change="${CSS.escape(next.id)}"]`));
          }}
          onCancel={(how) => {
            setEditing(null);
            if (how === "escape") focusLater(changeButton);
          }}
          className="flex-1"
        />
      </li>
    );

  return (
    <li data-target-row={shard.id} className="flex min-w-0 items-center gap-1">
      {/* Not a field (so it doesn't read as a second "Add a shard"): the name with a visible pencil; activated, it becomes the search. */}
      <KitTooltip label={`Change ${shard.name}`} hint="Pick another shard for this row" className="min-w-0 flex-1">
        <KitButton
          variant="ghost"
          data-target-change={shard.id}
          aria-label={`Change ${shard.name}`}
          aria-haspopup="listbox"
          onClick={() => setEditing({ initial: "" })}
          onKeyDown={(e) => {
            // Typing on the name starts the search with that letter, as in today's box.
            if (e.key.length !== 1 || e.key === " " || e.ctrlKey || e.metaKey || e.altKey) return;
            e.preventDefault();
            setEditing({ initial: e.key });
          }}
          className="group/change -ml-1 h-8 w-full min-w-0 shrink justify-start gap-1.5 px-1 pointer-coarse:h-11"
        >
          <ShardLabel shard={shard} interactive={false} truncate />
          <Pencil aria-hidden className="size-3 shrink-0 text-fg-meta transition-colors duration-(--duration-hover) group-hover/change:text-fg-body" />
        </KitButton>
      </KitTooltip>
      <NumberField
        label={`${shard.name} quantity`}
        value={target.quantity}
        // An emptied field keeps the quantity (and shows it again on blur) instead of fighting the typing.
        emptyValue={target.quantity}
        onChange={(quantity) => quantity !== null && targetActions.setQuantity(shard.id, quantity)}
        integer
        min={1}
        max={MAX_TARGET_QUANTITY}
        step={1}
        width="w-14"
        className="shrink-0"
      />
      <KitTooltip label={`Set to max (${max})`}>
        <KitButton variant="ghost" onClick={() => targetActions.setQuantity(shard.id, max)} className="h-8 px-2 pointer-coarse:h-11">
          Max
        </KitButton>
      </KitTooltip>
      <IconButton
        aria-label={`Remove ${shard.name}`}
        onClick={() => {
          targetActions.remove(shard.id);
          // Keyboard and mouse users land on "Add a shard"; phones keep the keyboard closed.
          if (window.matchMedia("(pointer: fine)").matches) focusLater(() => document.querySelector<HTMLElement>("[data-target-search]"));
        }}
        className="pointer-coarse:size-11"
      >
        <X />
      </IconButton>
    </li>
  );
};

export const TargetsGroup = () => {
  const { shards, byId, targets, targetActions, unfinished, inventory } = useCalculator();
  // Select Shards' props, taken when it opens: they must stay the same objects while it is open (the dialog resets its
  // picks whenever initialSelections changes; CalculatorForm memoised it for the same reason).
  const [browsing, setBrowsing] = useState<{ initial: Map<string, number>; owned: Map<string, number> } | null>(null);
  const rows = targets.flatMap((target) => {
    const shard = byId.get(target.shard);
    return shard ? [{ target, shard }] : [];
  });
  const listed = useMemo(() => new Set(targets.map((t) => t.shard)), [targets]);
  const missing = unfinished.filter((u) => !listed.has(u.shard)).length;
  // Select Shards: today's dialog, unchanged; Chameleon (single-target only) is never offered there.
  const pickable = useMemo(() => shards.filter((s) => !isSingleOnly(s.id)), [shards]);
  const several = rows.length > 1;
  const title = several ? "Target Shards" : "Target Shard";

  return (
    <section aria-label={title} className="space-y-2">
      <KitLabel
        actions={
          <InfoHint title={title} label="About Target Shard">
            What you want to make, and how many. Click a shard&apos;s name (the pencil) to change it; a shard you pick starts at what is left to max its
            attribute, and Max sets the full amount. Add a shard plans more of them together; Add all unfinished adds every attribute you own that isn&apos;t
            maxed yet.
          </InfoHint>
        }
      >
        {several ? (
          <span className="inline-flex items-center gap-1.5">
            Target Shards <Pill className="normal-case">{rows.length}</Pill>
          </span>
        ) : (
          "Target Shard"
        )}
      </KitLabel>
      {rows.length > 0 && (
        <ul className="space-y-1 pointer-coarse:space-y-0">
          {rows.map(({ target, shard }) => (
            <TargetRow key={shard.id} target={target} shard={shard} listed={listed} />
          ))}
        </ul>
      )}
      {/* "Add a shard" (owner: was "Search for a shard..."): adds a row at remaining-to-max (F20) and keeps focus for the next. */}
      <div className="flex min-w-0 items-center gap-1.5">
        <ShardSearch
          targetSearch
          label="Add a shard"
          placeholder="Add a shard"
          icon={<Plus />}
          skip={listed}
          onPick={(shard) => targetActions.add(shard.id)}
          className="flex-1"
        />
        <IconButton
          variant="neutral"
          size="md"
          aria-label="Select Shards"
          aria-haspopup="dialog"
          onClick={() => setBrowsing({ initial: new Map(targets.map((t) => [t.shard, t.quantity])), owned: new Map(inventory.attributes) })}
          className="pointer-coarse:size-11"
        >
          <Layers />
        </IconButton>
      </div>
      {(missing > 0 || several) && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {missing > 0 && (
            <LinkButton onClick={targetActions.addAllUnfinished} className={TOUCH_LINK}>
              Add all unfinished ({missing})
            </LinkButton>
          )}
          {several && (
            <LinkButton onClick={targetActions.clearAll} className={cn("ml-auto", TOUCH_LINK)}>
              Clear all
            </LinkButton>
          )}
        </div>
      )}
      {browsing && (
        <MultiSelectShardModal
          isOpen
          onClose={() => setBrowsing(null)}
          shards={pickable}
          initialSelections={browsing.initial}
          ownedAttributes={browsing.owned}
          onDone={(selected) => {
            targetActions.fromSelection(selected.map(({ shard, quantity }) => ({ shard: shard.id, quantity })));
            setBrowsing(null);
          }}
        />
      )}
    </section>
  );
};
