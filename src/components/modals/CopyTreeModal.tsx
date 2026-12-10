import { useId, useState } from "react";
import { cn, DialogFrame, KitButton, ModalDialog, Pill, surface } from "../ui";
import type { TreeExportOptions } from "../../types/types";
import { loadTreeExportOptions, saveTreeExportOptions } from "../../utilities";
import { SwitchRow } from "./parts";
import { OPTION_CARD, STRETCHED_BUTTON } from "./styles";

interface CopyTreeModalProps {
  open: boolean;
  onClose: () => void;
  /** Leave out to hide the SkyOcean option (its format holds one tree, not a materials list). */
  onCopySkyOcean?: () => void;
  onCopyNoFrills: (options: TreeExportOptions) => void;
  onCopySkyHanni: () => void;
  materialsOnly?: boolean;
  /** The dialog's title (default "Copy Materials" with `materialsOnly`, else "Copy Fusion Tree"). */
  title?: string;
  /** Multi-shard mode: the export is the selected trees, not only the materials list (NoFrills lists fusions too). */
  exportsTrees?: boolean;
  /** Inventory results: ask whether the player's NoFrills reads their Hunting Box. */
  inventoryMode?: boolean;
}

/**
 * One export format: name and mod link on the left, what the mod does with it on the right. The copy button and the
 * download link sit side by side (no link inside a button): the button's ::after covers the card, the link is on top.
 */
const FormatOption = ({ name, mod, url, badge, onClick }: { name: string; mod: string; url: string; badge: string; onClick: () => void }) => {
  const badgeId = useId();
  return (
    <div className={OPTION_CARD}>
      <span className="min-w-0">
        <button
          type="button"
          data-stretched
          onClick={onClick}
          aria-describedby={badgeId}
          className={cn(STRETCHED_BUTTON, "block text-body font-medium text-fg")}
        >
          {name}
        </button>
        {/* On touch the link is its own 44 px line (not an invisible hit area reaching up over the format name: taps meant to copy
            opened the mod's page, S4 verifier2). */}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="relative focus-ring inline-flex rounded-inner text-secondary text-go-fg hover:underline pointer-coarse:min-h-11 pointer-coarse:items-center"
        >
          Download {mod}
        </a>
      </span>
      <span id={badgeId} className="flex">
        <Pill>{badge}</Pill>
      </span>
    </div>
  );
};

/**
 * Each export is made the way its mod reads it, so there is nothing to set: SkyOcean and SkyHanni
 * count the player's Hunting Box themselves. The one thing the site can't know is a NoFrills setting
 * ("Apply From Box"), which decides whether NoFrills amounts include the shards already owned.
 */
export const CopyTreeModal = ({
  open,
  onClose,
  onCopySkyOcean,
  onCopyNoFrills,
  onCopySkyHanni,
  materialsOnly = false,
  title,
  exportsTrees = false,
  inventoryMode = false,
}: CopyTreeModalProps) => {
  const [options, setOptions] = useState<TreeExportOptions>(loadTreeExportOptions);

  if (!open) return null;

  const setNoFrillsReadsBox = (noFrillsReadsBox: boolean) => {
    const next = { ...options, noFrillsReadsBox };
    setOptions(next);
    saveTreeExportOptions(next);
  };

  const handleCopySkyOcean = () => {
    onCopySkyOcean?.();
    onClose();
  };

  const handleCopyNoFrills = () => {
    onCopyNoFrills({ noFrillsReadsBox: inventoryMode && options.noFrillsReadsBox });
    onClose();
  };

  const handleCopySkyHanni = () => {
    onCopySkyHanni();
    onClose();
  };

  return (
    <ModalDialog labelledBy="copy-tree-title" onClose={onClose} maxWidth="max-w-md">
      <DialogFrame
        id="copy-tree-title"
        title={title ?? (materialsOnly ? "Copy Materials" : "Copy Fusion Tree")}
        onClose={onClose}
        footer={
          <KitButton size="md" onClick={onClose}>
            Close
          </KitButton>
        }
      >
        <div>
          <p className="text-body text-fg-body">
            {materialsOnly
              ? "Copy your materials list to paste into a mod for tracking."
              : "Choose the format you want to copy. You can paste it into the respective mod or share with others."}
          </p>
          <div className="text-secondary text-fg-meta">JSONs are Gzipped + base64 encoded strings</div>
        </div>

        <div className="space-y-3">
          {!materialsOnly && onCopySkyOcean && (
            <FormatOption
              name="SkyOcean format"
              mod="SkyOcean"
              url="https://modrinth.com/mod/skyocean"
              badge="Shard Tracker + Fusion Helper"
              onClick={handleCopySkyOcean}
            />
          )}
          <FormatOption
            name="NoFrills format"
            mod="NoFrills"
            url="https://modrinth.com/mod/nofrills"
            badge={materialsOnly && !exportsTrees ? "Shard Tracker (Only Direct)" : "Shard Tracker"}
            onClick={handleCopyNoFrills}
          />
          {inventoryMode && (
            <div className={cn(surface.card, "-mt-1 px-3 py-1.5")}>
              <SwitchRow
                label="My NoFrills reads my Hunting Box"
                checked={options.noFrillsReadsBox}
                onChange={setNoFrillsReadsBox}
                hint={`Only for NoFrills. Its Shard Tracker counts the shards you get after importing, so the amounts are only what you still need. If you turned on its "Apply From Box" setting, it counts your Hunting Box instead: turn this on too, so the amounts include the shards you already own. SkyOcean and SkyHanni always count your Hunting Box.`}
              />
            </div>
          )}
          <FormatOption
            name="SkyHanni format"
            mod="SkyHanni"
            url="https://modrinth.com/mod/skyhanni"
            badge="Shard Tracker (Only Direct)"
            onClick={handleCopySkyHanni}
          />
        </div>
      </DialogFrame>
    </ModalDialog>
  );
};
