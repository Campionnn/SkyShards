import { useState } from "react";
import { Popover } from "../../components/ui";
import type { ProfileType } from "../../utilities";
import { chipSummary, type ChipFit } from "./chipText";
import { openManageInventory } from "./manageInventory";
import { ProfileChip } from "./ProfileChip";
import { ProfilePanel } from "./ProfilePanel";
import { ProfileSheet } from "./ProfileSheet";
import { useSwitchProfile } from "./useSwitchProfile";
import { useProfileSummary } from "./useYou";

/**
 * The header's profile slot (connected-site S-YOU-02 / 05): the chip, and what it opens: a popover under it on desktop,
 * a bottom sheet on phones. Data from `useProfileSummary()`; the switch writes the calculator form (`useSwitchProfile`);
 * Manage Inventory opens the page's own dialog or the app-wide one (`openManageInventory`).
 */
export const ProfileMenu = ({ fit, phone }: { fit: ChipFit; phone: boolean }) => {
  const summary = useProfileSummary();
  const switchProfile = useSwitchProfile();
  const [chip, setChip] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const close = () => setOpen(false);

  const panel = (
    <ProfilePanel
      summary={summary}
      now={now}
      onProfile={(profile: ProfileType) => switchProfile(profile)}
      onManage={() => {
        close();
        openManageInventory();
      }}
      onNavigate={close}
    />
  );

  return (
    <>
      <ProfileChip
        ref={setChip}
        summary={summary}
        fit={fit}
        phone={phone}
        open={open}
        onClick={() => {
          setNow(Date.now());
          setOpen((o) => !o);
        }}
      />
      {phone ? (
        open && (
          <ProfileSheet title="Your profile" meta={chipSummary(summary)} onClose={close}>
            {panel}
          </ProfileSheet>
        )
      ) : (
        <Popover
          anchor={chip}
          open={open}
          onClose={close}
          label="Your profile"
          width={360}
          align="end"
          className="scrollbar-dark max-h-[calc(100dvh-4rem)] overflow-y-auto"
        >
          {panel}
        </Popover>
      )}
    </>
  );
};
