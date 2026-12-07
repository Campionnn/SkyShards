import { useRef, useState } from "react";
import { InfoHint, KitButton, Popover } from "../../components/ui";
// The file, not the hooks barrel: the barrel's useCustomRates imports the profile feature.
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { timeAgo } from "../profile/panelText";
import { useYou } from "../profile/useYou";
import type { CalculationFormData } from "../../schemas";
import type { HypixelProfileMeta } from "../../utilities";
import { BADGE_FIELDS, fieldProvenance, formatCount, restoreLabel, valueText, type BadgeField } from "./importText";

// Provenance badges (IMP-06; owner decision 4): a small neutral pill after a calculator field's title, "imported" while
// the field holds what the last Hypixel import wrote, "edited" once the player changed it (lowercase, like D15's neutral
// "custom" pill). "imported" opens an InfoHint (where it came from; Hunting Fortune and Safari list their Sources);
// "edited" opens a small Popover with the one action "Use Hypixel's 153". Renders nothing for a field the import never
// wrote. CalculatorForm places it next to the title (outside the heading).

const PILL =
  "inline-flex items-center rounded-inner bg-fg-muted/10 px-1.5 py-px text-meta font-medium text-fg-muted transition-colors duration-(--duration-hover) hover:bg-fg-muted/20 hover:text-fg-body";

const Sources = ({ lines, total }: { lines: [string, number][]; total: number }) => (
  <ul className="space-y-0.5">
    {lines.map(([label, value]) => (
      <li key={label} className="flex justify-between gap-3">
        <span className="min-w-0 truncate">{label}</span>
        <span className="shrink-0 tabular-nums text-fg-body">+{formatCount(value)}</span>
      </li>
    ))}
    <li className="mt-1 flex justify-between gap-3 border-t border-line pt-1">
      <span>Total</span>
      <span className="shrink-0 font-semibold tabular-nums text-fg">{formatCount(total)}</span>
    </li>
  </ul>
);

export const ImportBadge = ({
  field,
  meta: metaProp,
}: {
  field: BadgeField;
  /** Default: the You store's import (the /design gallery passes its own). */ meta?: HypixelProfileMeta | null;
}) => {
  const { form, setForm } = useCalculatorState();
  const stored = useYou((you) => you.profileMeta);
  const meta = metaProp === undefined ? stored : metaProp;
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  // Both states render this same wrapper (React keeps it), so focus can move to the "imported" trigger after a restore.
  const wrapper = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const state = fieldProvenance(field, form, meta);
  if (!state || !meta) return null;

  const { label, keys, breakdown } = BADGE_FIELDS[field];
  const from = `${meta.username} · ${meta.profileName}`;
  const when = timeAgo(meta.lastImportTime, now);

  if (state.kind === "imported") {
    const lines = breakdown ? Object.entries(meta.breakdown?.[breakdown] ?? {}) : [];
    const total = keys.length === 1 ? Number(meta.fields?.[keys[0]] ?? 0) : 0;
    return (
      // my-1: the 44 px touch target stays off the field under the title.
      <span ref={wrapper} className="my-1 inline-flex">
        <InfoHint
          trigger={<span className={PILL}>imported</span>}
          title={`From ${from}`}
          label={`${label}: imported from Hypixel`}
          width={290}
          className="rounded-inner"
        >
          <p>{field === "shardLevels" ? `Imported ${when}: all 9 levels, from your attributes.` : `Imported ${when}.`}</p>
          {lines.length > 0 && <Sources lines={lines} total={total} />}
        </InfoHint>
      </span>
    );
  }

  const said = (Object.entries(state.changed) as [(typeof keys)[number], unknown][]).map(([key, value]) => valueText(key, value)).join(", ");
  return (
    <span ref={wrapper} className="my-1 inline-flex">
      <button
        ref={setAnchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: edited after the import`}
        onClick={() => {
          setNow(Date.now());
          setOpen((o) => !o);
        }}
        className={`hit-area focus-ring cursor-pointer ${PILL}`}
      >
        edited
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} label={`${label}: edited`} width={264}>
        <div className="space-y-2 p-3">
          <div className="text-body font-semibold text-fg">You changed this</div>
          <p className="text-secondary text-fg-muted">
            Hypixel said <b className="font-semibold text-fg-body">{said}</b> · {from}, imported {when}.
          </p>
          <KitButton
            data-autofocus
            onClick={() => {
              setForm((current) => ({ ...current, ...(state.changed as Partial<CalculationFormData>) }));
              setOpen(false);
              // The "edited" button goes away: keep focus on the badge, now "imported".
              requestAnimationFrame(() => wrapper.current?.querySelector<HTMLElement>("button")?.focus());
            }}
          >
            {restoreLabel(state.changed)}
          </KitButton>
        </div>
      </Popover>
    </span>
  );
};
