import { Download, RefreshCw } from "lucide-react";
import { cn, InfoHint, KitButton, LinkButton, surface, useToast } from "../../components/ui";
import { Avatar } from "../profile/ProfileChip";
import { timeAgo } from "../profile/panelText";
import { useYou } from "../profile/useYou";
import type { HypixelProfileMeta } from "../../utilities";
import { IMPORT_TOAST_ID, openHypixelImport, useLastImportUndo } from "./importHost";

// The "Import from Hypixel" entry (IMP-09; approved mockup /mockup/import), one component in four places:
// - "settings": first in the calculator's settings column (above Inventory; on phones above "Show Configuration").
// - "chip": in the header chip panel's `importCard` slot, under the panel's own "Hypixel import" line (no summary there).
// - "inventory": Manage Inventory's toolbar, in place of the old username + Import row.
// - "firstRun": inside the first visit's Choose Profile card (owner decision 3).
// Nothing imported: "Import from Hypixel" opens the dialog at its username field. Imported: one summary line (the chip's
// initial avatar, "Ke5o · Banana", "Imported 2 hr ago") with Import again, which fetches the same profile at once.
// Neutral buttons: the entry sits right above the legacy purple Inventory panel, so it doesn't compete with it, and the
// calculator has no primary action (Greenhouse: accent / primary only where importing is the main action).

export type ImportEntryVariant = "settings" | "chip" | "inventory" | "firstRun";

const HINT =
  "Fills in Hunting Fortune, Safari Hunting Fortune, your shard levels, attributes and inventory from your SkyBlock profile. You see every change before anything is saved, and everything stays editable.";

export interface ImportEntryProps {
  variant: ImportEntryVariant;
  /** After the entry opened the dialog (the chip panel closes itself). */
  onOpen?: () => void;
  /** The import shown; default: the You store's (the /design gallery passes its own). */
  meta?: HypixelProfileMeta | null;
  className?: string;
}

export const ImportEntry = ({ variant, onOpen, meta: metaProp, className }: ImportEntryProps) => {
  const stored = useYou((you) => you.profileMeta);
  const meta = metaProp === undefined ? stored : metaProp;
  // After an Apply: "Undo import" until the next import or a reload (owner decision 5). The same Undo as the toast's:
  // running it here also dismisses the toast; the toast's Undo clears this.
  const lastUndo = useLastImportUndo();
  const { dismiss } = useToast();
  const undo = lastUndo
    ? () => {
        lastUndo();
        dismiss(IMPORT_TOAST_ID);
      }
    : null;

  const open = () => {
    openHypixelImport();
    onOpen?.();
  };
  const again = () => {
    if (!meta) return open();
    openHypixelImport({ username: meta.username, ...(meta.profileId ? { profileId: meta.profileId } : {}), autoStart: true });
    onOpen?.();
  };

  const openButton = (wide: boolean) => (
    <KitButton size="md" onClick={open} aria-haspopup="dialog" className={cn("pointer-coarse:h-11", wide && "w-full")}>
      <Download /> Import from Hypixel
    </KitButton>
  );
  const againButton = (wide: boolean) => (
    <KitButton size="md" onClick={again} aria-haspopup="dialog" data-import-again className={cn("pointer-coarse:h-11", wide && "flex-1")}>
      <RefreshCw /> Import again
    </KitButton>
  );

  if (variant === "firstRun") return <div className={className}>{openButton(true)}</div>;

  if (variant === "chip")
    return (
      <div className={cn("flex min-w-0 items-center gap-3", className)} data-import-entry="chip">
        {meta ? againButton(true) : openButton(true)}
        {meta && undo && <LinkButton onClick={undo}>Undo import</LinkButton>}
      </div>
    );

  const summary = meta && (
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      <Avatar username={meta.username} large />
      <div className="min-w-0 flex-1">
        {/* The username truncates alone; the profile name always shows. */}
        <div className="flex min-w-0 items-baseline gap-1 text-body">
          <span className="min-w-0 truncate font-semibold text-fg" title={meta.username}>
            {meta.username}
          </span>
          <span className="shrink-0 text-fg-muted">· {meta.profileName}</span>
        </div>
        {/* Wraps between the parts, never inside one. */}
        <div className="flex flex-wrap items-baseline gap-x-2 text-meta text-fg-meta">
          <span className="whitespace-nowrap">Imported {timeAgo(meta.lastImportTime, Date.now())}</span>
          {undo && (
            <LinkButton onClick={undo} className="whitespace-nowrap text-meta">
              Undo import
            </LinkButton>
          )}
        </div>
      </div>
    </div>
  );

  if (variant === "inventory")
    return (
      <div className={cn("flex min-w-0 items-center gap-2.5", className)} data-import-entry="inventory">
        {meta ? (
          <>
            {summary}
            {againButton(false)}
          </>
        ) : (
          <div className="flex min-w-0 items-center gap-1.5 pr-3">
            {openButton(false)}
            <InfoHint title="Import from Hypixel" label="About Import from Hypixel" width={300}>
              {HINT}
            </InfoHint>
          </div>
        )}
      </div>
    );

  return (
    <section
      aria-label="Import from Hypixel"
      data-import-entry="settings"
      className={cn(surface.card, "flex min-w-0 items-center gap-2.5 px-3 py-2.5", className)}
    >
      {meta ? (
        summary
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <h2 className="truncate text-body font-semibold text-fg">Import from Hypixel</h2>
          <InfoHint title="Import from Hypixel" label="About Import from Hypixel" width={300}>
            {HINT}
          </InfoHint>
        </div>
      )}
      {meta ? (
        againButton(false)
      ) : (
        <KitButton size="md" onClick={open} aria-haspopup="dialog" className="pointer-coarse:h-11">
          <Download /> Import
        </KitButton>
      )}
    </section>
  );
};
