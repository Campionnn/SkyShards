import { useEffect, useMemo, useRef } from "react";
import { cn, KitLabel } from "../../components/ui";
import { CARD_SIZE, drawShareCard, imageTiles, type ImageLike } from "../../share/image";
import type { CardModel, ShareInput } from "../../share/types";
import type { Shard } from "../../types/types";
import { previewMeta, sharePreviewOf, type PreviewShare } from "./sharePreviewModel";
import { SHARE_TEXT } from "./shareText";

// The Share popover's "Discord preview" (approved mockup, review P2-8): what Discord shows for the link, small, decided by
// the real embed (sharePreviewModel.ts). With a picture: the title line and the card picture, drawn here by the same
// drawShareCard the API's renderer runs (src/share/image.ts) on a <canvas> at CARD_SIZE (960×520, a 480×260 layout at 2×)
// scaled to the popover's width; the site's fonts (public/fonts, the @font-face in index.css) and the shard icons are loaded
// first. Without one (one target): the title, the settings line and the first target's icon.

const assetUrl = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`;

const loadIcon = (path: string) =>
  new Promise<[string, ImageLike | null]>((resolve) => {
    const img = new Image();
    img.onload = () => resolve([path, img]);
    img.onerror = () => resolve([path, null]);
    img.src = assetUrl(path);
  });

/** The faces image.ts draws with: Orbitron 900 (the wordmark), Inter 400 / 500 / 600. */
const FONTS = ["900 16px Orbitron", "400 16px Inter", "500 16px Inter", "600 16px Inter"];

const CardCanvas = ({ card, className }: { card: CardModel; className?: string }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    const paths = [...new Set(imageTiles(card).targets.map((target) => target.iconPath))];
    const fonts = typeof document !== "undefined" && document.fonts ? FONTS.map((font) => document.fonts.load(font).catch(() => [])) : [];
    void Promise.all([Promise.all(paths.map(loadIcon)), ...fonts]).then(([icons]) => {
      const ctx = canvas.current?.getContext("2d");
      if (!alive || !ctx) return;
      const byPath = new Map(icons);
      ctx.clearRect(0, 0, CARD_SIZE.width, CARD_SIZE.height);
      drawShareCard(ctx, card, { icon: (path) => byPath.get(path) ?? null }, "card");
    });
    return () => {
      alive = false;
    };
  }, [card]);
  return (
    <canvas
      ref={canvas}
      width={CARD_SIZE.width}
      height={CARD_SIZE.height}
      role="img"
      aria-label={card.title}
      data-share-card-image
      className={cn("block h-auto w-full bg-surface-well", className)}
      style={{ aspectRatio: `${CARD_SIZE.width} / ${CARD_SIZE.height}` }}
    />
  );
};

export interface SharePreviewProps {
  /** The link's inputs. */
  input: ShareInput;
  /** The share as Discord gets it: the /c/ code, or the stored /s/ id. */
  share: PreviewShare;
  /** Every shard (names, rarities, icons). */
  shards: readonly Shard[];
}

export const SharePreview = ({ input, share, shards }: SharePreviewProps) => {
  const meta = useMemo(() => previewMeta(shards, __SHARE_DATA_VERSION__), [shards]);
  // `share` may be a new object per render: its id / code is what matters.
  const id = "id" in share ? share.id : null;
  const code = "code" in share ? share.code : "";
  const { card, picture } = useMemo(() => sharePreviewOf(input, id ? { id } : { code }, meta), [input, id, code, meta]);
  const icon = card.targets[0]?.iconPath;
  return (
    <figure aria-label={SHARE_TEXT.discordPreview} data-share-preview={picture ? "picture" : "card"} className="space-y-1.5">
      <KitLabel>{SHARE_TEXT.discordPreview}</KitLabel>
      {picture ? (
        <>
          <figcaption className="truncate text-body font-semibold text-fg" title={card.title}>
            {card.title}
          </figcaption>
          <CardCanvas card={card} className="rounded-control border border-line" />
        </>
      ) : (
        <div className="flex min-w-0 items-start gap-3 rounded-control border border-line p-2.5">
          <figcaption className="min-w-0 flex-1">
            <p className="text-body font-semibold text-fg">{card.title}</p>
            <p className="text-meta text-fg-meta">{card.settingsLine}</p>
          </figcaption>
          {icon && <img src={assetUrl(icon)} alt="" className="size-12 shrink-0 object-contain" draggable={false} />}
        </div>
      )}
    </figure>
  );
};
