// What the Share popover's "Discord preview" shows (approved mockup, review P2-8), decided by the real embed: the card
// Discord gets for the link (src/share card.ts + embed.ts, as the Pages Function builds it on https://skyshards.com) once
// the API has drawn its picture. With a gallery picture (2+ targets) the preview is the title line and the picture; a card
// without one (one target, or a link too long for its image URLs) shows its title, settings line and icon.

import { SHARE_SITE_URL } from "../../share/codec";
import { shareCard } from "../../share/card";
import { shareEmbed } from "../../share/embed";
import { buildShareMeta } from "../../share/meta";
import type { CardModel, ShareImages, ShareInput, ShareMeta } from "../../share/types";
import type { Shard } from "../../types/types";

/** The API that serves the card images (functions/_lib/embedCore DEFAULT_API_ORIGIN). */
const IMAGE_API = "https://api.skyshards.com";
/** A render version as the API's `ready` answers it (`?v=`), for URLs the length of the real ones. */
const IMAGE_VERSION = "abcd1234";

/** The share named as the Function names it: a code (/c/) or a stored id (/s/). */
export type PreviewShare = { code: string } | { id: string };

/** "/c/<code>" or "/s/<id>". */
export const previewPath = (share: PreviewShare): string => ("id" in share ? `/s/${share.id}` : `/c/${share.code}`);

/** The image URLs the Function puts in the card once the API has drawn them (functions/_lib/sharePage.ts `shareApi`). */
export const previewImages = (share: PreviewShare): ShareImages =>
  "id" in share
    ? { card: `${IMAGE_API}/skyshards/share/${share.id}.png?v=${IMAGE_VERSION}`, og: `${IMAGE_API}/skyshards/share/${share.id}/og.png?v=${IMAGE_VERSION}` }
    : {
        card: `${IMAGE_API}/skyshards/share/c/${share.code}.png?v=${IMAGE_VERSION}`,
        og: `${IMAGE_API}/skyshards/share/c/${share.code}/og.png?v=${IMAGE_VERSION}`,
      };

/** The build's ShareMeta (dist/share-meta.json) from the shards the page loaded: same names, rarities and slugs. */
export const previewMeta = (shards: readonly Pick<Shard, "id" | "name" | "rarity" | "internal_id">[], dataVersion: string): ShareMeta =>
  buildShareMeta({ shards: Object.fromEntries(shards.map((shard) => [shard.id, shard])) }, dataVersion);

export interface SharePreviewModel {
  card: CardModel;
  /** Discord shows the drawn picture (a gallery) for this card: the preview draws it. */
  picture: boolean;
}

/** The card Discord shows for `input` at `share`, and whether it carries the picture. */
export const sharePreviewOf = (input: ShareInput, share: PreviewShare, meta: ShareMeta): SharePreviewModel => {
  const card = shareCard(input, meta, { site: SHARE_SITE_URL, path: previewPath(share) });
  const picture = shareEmbed(card, previewImages(share)).component.components.some((child) => child.type === 12);
  return { card, picture };
};
