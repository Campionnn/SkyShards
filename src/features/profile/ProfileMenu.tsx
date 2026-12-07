import { lazy, Suspense, useMemo, useState } from "react";
// The file, not the hooks barrel: the barrel's useCustomRates imports this feature.
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { countOwned, type ChipFacts, type ChipFit } from "./chipText";
import { ProfileChip } from "./ProfileChip";
import { useYou } from "./useYou";

const loadSurface = () => import("./ProfileMenuSurface");
const ProfileMenuSurface = lazy(() => loadSurface().then((m) => ({ default: m.ProfileMenuSurface })));

/**
 * The header's profile slot (connected-site S-YOU-02 / 05): the chip, and what it opens (the popover on desktop, the
 * bottom sheet on phones: ProfileMenuSurface, with the full `useProfileSummary()`). The chip is on every page and reads
 * only what it shows; what it opens loads on first hover, focus or press, so it costs the first page load nothing.
 */
export const ProfileMenu = ({ fit, phone }: { fit: ChipFit; phone: boolean }) => {
  const inventory = useYou((you) => you.inventory);
  const profileMeta = useYou((you) => you.profileMeta);
  const { form } = useCalculatorState();
  const profileType = form.ironManView ? "ironman" : "normal";
  const facts = useMemo<ChipFacts>(() => ({ profileType, profileMeta, shardsOwned: countOwned(inventory) }), [profileType, profileMeta, inventory]);
  const [chip, setChip] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const preload = () => void loadSurface().catch(() => undefined);

  return (
    <>
      <ProfileChip
        ref={setChip}
        facts={facts}
        fit={fit}
        phone={phone}
        open={open}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={() => {
          setNow(Date.now());
          setOpen((o) => !o);
        }}
      />
      {open && (
        <Suspense fallback={null}>
          <ProfileMenuSurface anchor={chip} phone={phone} now={now} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
};
