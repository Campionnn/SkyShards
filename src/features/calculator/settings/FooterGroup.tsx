import { useCallback, useState } from "react";
import { InfoHint, KitButton, LinkButton, Popover, Switch } from "../../../components/ui";
import { clearAllStorage } from "../../../utilities";
import { reloadYou } from "../../profile/youStore";
import { useCalculator } from "../context";

// The column's footer (mockup-spec §2.7): Auto Save + its hint (today's text, F16), Reset Everything (F38) as a quiet
// problem-toned link with a small confirm popover (decision 14: "Reset everything?" + what it clears). It clears every
// saved key and reloads, so it can't offer an Undo toast.

/** Today's Reset Everything: clear storage, drop the You store's in-memory copy (so nothing re-saves it), reload without cache. */
const resetEverything = () => {
  clearAllStorage();
  reloadYou();
  window.location.href = window.location.href.split("?")[0] + "?nocache=" + Date.now();
};

export const FooterGroup = () => {
  const { saveEnabled, setSaveEnabled } = useCalculator();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  // LinkButton takes no ref: the wrapper hands its button to the popover (focus returns there on close).
  const anchorRef = useCallback((el: HTMLSpanElement | null) => setAnchor(el?.querySelector("button") ?? null), []);
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-2">
      <Switch checked={saveEnabled} onChange={setSaveEnabled} label="Auto Save" showLabel className="pointer-coarse:min-h-11" />
      <InfoHint title="Auto Save" label="About Auto Save" guide="auto-save">
        Automatically saves all your settings (fortune, shard levels, etc.) in your browser. Data is restored when the page reloads.
      </InfoHint>
      <span ref={anchorRef} className="ml-auto inline-flex">
        <LinkButton
          aria-haspopup="dialog"
          aria-expanded={confirming}
          onClick={() => setConfirming((c) => !c)}
          className="text-problem decoration-problem/40 enabled:hover:text-problem enabled:hover:decoration-problem pointer-coarse:min-h-11"
        >
          Reset Everything
        </LinkButton>
      </span>
      <Popover anchor={anchor} open={confirming} onClose={() => setConfirming(false)} label="Reset Everything" align="end" width={264}>
        <div className="space-y-2 p-2">
          <p className="text-body font-semibold text-fg">Reset everything?</p>
          <p className="text-secondary text-fg-muted">Clears every saved setting, target, inventory and import in this browser, then reloads the page.</p>
          <div className="flex justify-end gap-1.5">
            <KitButton variant="ghost" size="md" data-autofocus onClick={() => setConfirming(false)} className="pointer-coarse:h-11">
              Cancel
            </KitButton>
            <KitButton variant="danger" size="md" onClick={resetEverything} className="pointer-coarse:h-11">
              Reset Everything
            </KitButton>
          </div>
        </div>
      </Popover>
    </div>
  );
};
