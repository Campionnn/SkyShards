import { useId, useMemo, useState } from "react";
import { DialogFrame, KitButton, KitInput, ListRowButton, ModalDialog, ToggleChip } from "../../components/ui";
import { useShards } from "../../hooks/useShards";
import type { Shard } from "../../types/types";
import { ShardLabel } from "../shard/ShardLabel";
import { browseShards, familyLine } from "./browse";
import { fmtInt } from "./format";

// Today's ⊞ "Browse all shards" on both fields, on the kit ModalDialog: today's words ("Browse All Shards", "Search
// shards...", the rarity filter as chips, Reset, "Showing N of M shards", No shards found matching “q”). A pick fills the
// field it was opened from and drives the page, like a typed pick. (The calculator's browse dialog became the multi-select
// "Select Shards" in P5; a single pick needs this simpler one.)

const RARITIES: readonly { id: Shard["rarity"]; label: string }[] = [
  { id: "common", label: "Common" },
  { id: "uncommon", label: "Uncommon" },
  { id: "rare", label: "Rare" },
  { id: "epic", label: "Epic" },
  { id: "legendary", label: "Legendary" },
];

export const BrowseShards = ({ fieldLabel, onPick, onClose }: { fieldLabel: string; onPick: (shard: Shard) => void; onClose: () => void }) => {
  const { shards } = useShards();
  const [query, setQuery] = useState("");
  const [rarities, setRarities] = useState<ReadonlySet<string>>(new Set());
  const titleId = useId();
  const list = useMemo(() => browseShards(shards, query, rarities), [shards, query, rarities]);
  const filtered = query.trim() !== "" || rarities.size > 0;
  return (
    <ModalDialog labelledBy={titleId} onClose={onClose} maxWidth="max-w-2xl" align="top">
      <DialogFrame
        id={titleId}
        title="Browse All Shards"
        onClose={onClose}
        toolbar={
          <>
            <KitInput
              data-autofocus
              type="search"
              aria-label={`Search shards for the ${fieldLabel}`}
              placeholder="Search shards..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full pointer-coarse:h-11"
            />
            <div role="group" aria-label="Rarity" className="flex flex-wrap items-center gap-1.5">
              {RARITIES.map((rarity) => (
                <ToggleChip
                  key={rarity.id}
                  pressed={rarities.has(rarity.id)}
                  onChange={(on) =>
                    setRarities((previous) => {
                      const next = new Set(previous);
                      if (on) next.add(rarity.id);
                      else next.delete(rarity.id);
                      return next;
                    })
                  }
                >
                  {rarity.label}
                </ToggleChip>
              ))}
              {filtered && (
                <KitButton
                  variant="ghost"
                  onClick={() => {
                    setQuery("");
                    setRarities(new Set());
                  }}
                >
                  Reset
                </KitButton>
              )}
            </div>
          </>
        }
        footer={
          <span className="mr-auto text-secondary text-fg-muted tabular-nums" role="status">
            Showing {fmtInt(list.length)} of {fmtInt(shards.length)} shards
          </span>
        }
      >
        {list.length === 0 ? (
          <p className="py-6 text-center text-body text-fg-muted">No shards found matching “{query.trim()}”</p>
        ) : (
          <ul aria-label="Shards" className="grid gap-0.5 sm:grid-cols-2">
            {list.map((shard) => (
              <li key={shard.id}>
                <ListRowButton
                  onClick={() => {
                    onPick(shard);
                    onClose();
                  }}
                  aria-label={`${shard.name}, ${shard.rarity}`}
                  className="items-center"
                >
                  <ShardLabel shard={shard} interactive={false} />
                  <span className="ml-auto truncate text-meta text-fg-meta">{familyLine(shard)}</span>
                </ListRowButton>
              </li>
            ))}
          </ul>
        )}
      </DialogFrame>
    </ModalDialog>
  );
};
