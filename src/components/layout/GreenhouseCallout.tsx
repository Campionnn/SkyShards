import { ExternalLink } from "lucide-react";
import { ButtonLink, Callout } from "../ui";

// D8 (connected-site S-YOU-04): the Greenhouse promo modal became this callout, on every page under the ad band (above it,
// it read as an ad). Owner 2026-12-06: shown again to people who closed the old modal, because Greenhouse changed a lot,
// so the dismissal is versioned (`dismissGreenhousePromo`, GREENHOUSE_PROMO_VERSION). The text is the owner's
// (approved as written); Close and Visit Greenhouse both dismiss it.

const GREENHOUSE_URL = "https://greenhouse.skyshards.com";

export const GreenhouseCallout = ({ onDismiss }: { onDismiss: () => void }) => (
  <Callout
    title="Check out SkyShards Greenhouse!"
    meta="The best Greenhouse layouts ranked by profit for your stats, plus a mutation calculator, designer and simulator"
    onDismiss={onDismiss}
    dismissLabel="Close"
    className="mb-3"
    actions={
      <ButtonLink href={GREENHOUSE_URL} newTab variant="accent" size="md" onClick={onDismiss}>
        Visit Greenhouse
        <ExternalLink aria-hidden />
        <span className="sr-only">(opens in a new tab)</span>
      </ButtonLink>
    }
  />
);
