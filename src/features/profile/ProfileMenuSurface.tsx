import { Popover } from "../../components/ui";
import { ImportEntry } from "../import/ImportEntry";
import { chipSummary } from "./chipText";
import { openManageInventory } from "./manageInventory";
import { ProfilePanel } from "./ProfilePanel";
import { ProfileSheet } from "./ProfileSheet";
import { useSwitchProfile } from "./useSwitchProfile";
import { useProfileSummary } from "./useProfileSummary";

/**
 * What the header chip opens (S-YOU-02 / 05), in a chunk of its own (ProfileMenu loads it on first hover, focus or press):
 * the popover under the chip on desktop, the bottom sheet on phones. Mounted only while open.
 */
export const ProfileMenuSurface = ({ anchor, phone, now, onClose }: { anchor: HTMLElement | null; phone: boolean; now: number; onClose: () => void }) => {
  const summary = useProfileSummary();
  const switchProfile = useSwitchProfile();
  const panel = (
    <ProfilePanel
      summary={summary}
      now={now}
      onProfile={switchProfile}
      onManage={() => {
        onClose();
        openManageInventory();
      }}
      onNavigate={onClose}
      // Import from Hypixel / Import again: the popover (or sheet) closes, the import dialog opens.
      importCard={<ImportEntry variant="chip" onOpen={onClose} />}
    />
  );
  return phone ? (
    <ProfileSheet title="Your profile" meta={chipSummary(summary)} onClose={onClose}>
      {panel}
    </ProfileSheet>
  ) : (
    <Popover
      anchor={anchor}
      open
      onClose={onClose}
      label="Your profile"
      width={360}
      align="end"
      className="scrollbar-dark max-h-[calc(100dvh-4rem)] overflow-y-auto"
    >
      {panel}
    </Popover>
  );
};
