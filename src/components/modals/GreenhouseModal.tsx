import { ButtonLink, DialogFrame, KitButton, ModalDialog } from "../ui";

interface GreenhouseModalProps {
  open: boolean;
  onClose: () => void;
}

const GREENHOUSE_URL = "https://greenhouse.skyshards.com";

export const GreenhouseModal = ({ open, onClose }: GreenhouseModalProps) => {
  if (!open) return null;

  return (
    <ModalDialog labelledBy="greenhouse-modal-title" onClose={onClose} maxWidth="max-w-md">
      <DialogFrame
        id="greenhouse-modal-title"
        title="SkyShards - Greenhouse Release"
        onClose={onClose}
        footer={
          <>
            <KitButton variant="ghost" size="md" onClick={onClose}>
              Close
            </KitButton>
            <ButtonLink href={GREENHOUSE_URL} newTab variant="primary" size="md" onClick={onClose}>
              Visit Greenhouse
            </ButtonLink>
          </>
        }
      >
        <div>
          <h3 className="mb-2 text-body font-semibold text-fg">Check out SkyShards Greenhouse!</h3>
          <p className="text-body text-fg-body">
            Visit greenhouse.skyshards.com for a greenhouse plot optimizer and designer with many features and helpful information about greenhouse and
            mutations!
          </p>
        </div>
      </DialogFrame>
    </ModalDialog>
  );
};
