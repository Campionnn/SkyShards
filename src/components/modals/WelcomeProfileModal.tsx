import { BookOpen } from "lucide-react";
import { ButtonLink, DialogFrame, ModalDialog, Pill } from "../ui";
import { OPTION_ROW } from "./styles";

interface WelcomeProfileModalProps {
  open: boolean;
  onSelectProfile: (profile: "ironman" | "normal") => void;
  onClose: () => void;
}

const GUIDE_URL = "/guide";

const PROFILES = [
  { value: "ironman", name: "Ironman", detail: "Self-sufficient progression", badge: "No Bazaar" },
  { value: "normal", name: "Normal", detail: "Bazaar trading allowed", badge: "Bazaar" },
] as const;

export const WelcomeProfileModal = ({ open, onSelectProfile, onClose }: WelcomeProfileModalProps) => {
  if (!open) return null;

  return (
    <ModalDialog labelledBy="welcome-profile-title" onClose={onClose} maxWidth="max-w-md">
      <DialogFrame
        id="welcome-profile-title"
        title="Choose Profile"
        onClose={onClose}
        footer={
          <ButtonLink href={GUIDE_URL} newTab variant="primary" size="md" className="mr-auto">
            <BookOpen />
            Read the Guide
          </ButtonLink>
        }
      >
        <div>
          <h3 className="text-body font-semibold text-fg">Welcome to SkyShards</h3>
          <p className="mt-1 text-body text-fg-body">Pick the profile type you play. You can change this later</p>
        </div>

        <div className="space-y-3">
          {PROFILES.map((profile) => (
            <button key={profile.value} type="button" onClick={() => onSelectProfile(profile.value)} className={OPTION_ROW}>
              <span className="min-w-0">
                <span className="block text-body font-medium text-fg">{profile.name}</span>
                <span className="block text-secondary text-fg-muted">{profile.detail}</span>
              </span>
              <Pill>{profile.badge}</Pill>
            </button>
          ))}
        </div>
      </DialogFrame>
    </ModalDialog>
  );
};
