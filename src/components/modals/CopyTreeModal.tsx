import { useState } from "react";
import { cn, DialogFrame, KitButton, ModalDialog, Pill, surface } from "../ui";
import type { TreeExportOptions } from "../../types/types";
import { loadTreeExportOptions, saveTreeExportOptions } from "../../utilities";
import { SwitchRow } from "./parts";
import { OPTION_ROW } from "./styles";

interface CopyTreeModalProps {
  open: boolean;
  onClose: () => void;
  /** Leave out to hide the SkyOcean option (its tree format has no way to express inventory shards). */
  onCopySkyOcean?: () => void;
  onCopyNoFrills: (options: TreeExportOptions) => void;
  onCopySkyHanni: (options: TreeExportOptions) => void;
  materialsOnly?: boolean;
  /** Inventory results: offer the "count shards you already own" switch. */
  inventoryMode?: boolean;
  /** Multi-shard mode with per-shard trees: offer exporting all of them instead of the materials list. */
  canExportAllTrees?: boolean;
}

/** One export format: name and mod link on the left, what the mod does with it on the right. */
const FormatOption = ({ name, mod, url, badge, onClick }: { name: string; mod: string; url: string; badge: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className={OPTION_ROW}>
    <span className="min-w-0">
      <span className="block text-body font-medium text-fg">{name}</span>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="focus-ring rounded-inner text-secondary text-go-fg hover:underline"
      >
        Download {mod}
      </a>
    </span>
    <Pill>{badge}</Pill>
  </button>
);

export const CopyTreeModal = ({
  open,
  onClose,
  onCopySkyOcean,
  onCopyNoFrills,
  onCopySkyHanni,
  materialsOnly = false,
  inventoryMode = false,
  canExportAllTrees = false,
}: CopyTreeModalProps) => {
  const [options, setOptions] = useState<TreeExportOptions>(loadTreeExportOptions);

  if (!open) return null;

  const setOption = (key: keyof TreeExportOptions, value: boolean) => {
    const next = { ...options, [key]: value };
    setOptions(next);
    saveTreeExportOptions(next);
  };

  // Options that don't apply here are passed as off, so they can't change the output unseen.
  const allTrees = materialsOnly && canExportAllTrees && options.allTrees;
  const exportsTrees = !materialsOnly || allTrees;
  const effectiveOptions: TreeExportOptions = {
    countOwned: inventoryMode && options.countOwned,
    includeFused: exportsTrees && options.includeFused,
    allTrees,
  };

  const handleCopySkyOcean = () => {
    onCopySkyOcean?.();
    onClose();
  };

  const handleCopyNoFrills = () => {
    onCopyNoFrills(effectiveOptions);
    onClose();
  };

  const handleCopySkyHanni = () => {
    onCopySkyHanni(effectiveOptions);
    onClose();
  };

  return (
    <ModalDialog labelledBy="copy-tree-title" onClose={onClose} maxWidth="max-w-md">
      <DialogFrame
        id="copy-tree-title"
        title={materialsOnly ? "Copy Materials" : "Copy Fusion Tree"}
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

        {(inventoryMode || exportsTrees || (materialsOnly && canExportAllTrees)) && (
          <div className={cn(surface.card, "px-3 py-1.5")}>
            {materialsOnly && canExportAllTrees && (
              <SwitchRow
                label="Export all selected fusion trees"
                checked={options.allTrees}
                onChange={(value) => setOption("allTrees", value)}
                hint="On: the fusion trees of every selected shard as one export, so fused shards and targets can be tracked too. Amounts of the same shard are added up. Off: only the materials list."
              />
            )}
            {inventoryMode && (
              <SwitchRow
                label="Count shards you already own"
                checked={options.countOwned}
                onChange={(value) => setOption("countOwned", value)}
                hint="On: amounts include the shards from your inventory, so a mod that counts what you own shows owned / total. Off: only what you still need to get."
              />
            )}
            {exportsTrees && (
              <SwitchRow
                label="Include fused shards (SkyHanni)"
                checked={options.includeFused}
                onChange={(value) => setOption("includeFused", value)}
                hint="Also list the shards you fuse, including the target, so the tracker shows when you have fused enough. NoFrills always lists them."
              />
            )}
          </div>
        )}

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
            badge={materialsOnly && !allTrees ? "Shard Tracker (Only Direct)" : "Shard Tracker"}
            onClick={handleCopyNoFrills}
          />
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
