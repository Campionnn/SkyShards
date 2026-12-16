import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Dropdown, InfoHint, MenuItem, NumberField, SettingSwitchRow } from "../../../components/ui";
import { KUUDRA_TIERS, SHARD_LEVELS } from "../../../constants";
import {
  KARMA,
  MAX_HUNTING_FORTUNE,
  MAX_KARMA_FORTUNE,
  MAX_SAFARI_HUNTING_FORTUNE,
  SAFARI_HUNTING_FORTUNE,
  UNIVERSAL_HUNTING_FORTUNE,
} from "../../../services/rateModel";
import { ImportBadge } from "../../import/ImportBadge";
import { ShardLabel } from "../../shard/ShardLabel";
import { SHARED_NOTES } from "../../share/shareText";
import { useCalculator } from "../context";
import { defaultCraftPenalty, levelItems, moneySet, type RailSection } from "./values";

// What a settings row shows when it is expanded in place (mockup-spec §2.6): today's fields and labels (CalculatorForm,
// HunterFortuneTooltip, LevelDropdown, KuudraDropdown, MoneyInput) on the kit. Every edit is `update(patch)`: written and
// recalculated (300 ms). Number fields show the saved value and follow outside changes (Max Stats, Reset Stats, a profile
// switch, an import).

const LINK = "hit-area focus-ring rounded-inner text-go-fg underline decoration-go-fg/40 underline-offset-[3px] hover:decoration-go-fg";

/** A labelled line inside an expanded row: label (+ badge) left, the control right. */
const FieldRow = ({ label, htmlFor, extra, children }: { label: string; htmlFor?: string; extra?: ReactNode; children: ReactNode }) => (
  <div className="flex min-h-8 min-w-0 items-center gap-2 pointer-coarse:min-h-11">
    {htmlFor ? (
      <label htmlFor={htmlFor} className="min-w-0 truncate text-body text-fg-body">
        {label}
      </label>
    ) : (
      <span className="min-w-0 truncate text-body text-fg-body">{label}</span>
    )}
    {extra}
    <span className="ml-auto flex shrink-0 items-center gap-1.5">{children}</span>
  </div>
);

/** A Sources list: "+50 HotF 3 perk" … then the total (today's HunterFortuneTooltip / SafariFortuneTooltip data). */
const Sources = ({ lines, total, totalLabel }: { lines: readonly { bonus: number; source: string; note?: string }[]; total: number; totalLabel: string }) => (
  <ul className="space-y-0.5">
    {lines.map(({ bonus, source, note }) => (
      <li key={source} className="flex justify-between gap-3">
        <span className="min-w-0">
          {source}
          {note && <span className="text-fg-meta"> {note}</span>}
        </span>
        <span className="shrink-0 text-fg-body tabular-nums">+{bonus}</span>
      </li>
    ))}
    <li className="mt-1 flex justify-between gap-3 border-t border-line pt-1">
      <span>{totalLabel}</span>
      <span className="shrink-0 font-semibold text-fg tabular-nums">{total}</span>
    </li>
  </ul>
);

const RARITIES = ["common", "uncommon", "rare", "epic", "legendary"] as const;

/** Where Hunting Fortune comes from, and the per-rarity totals at max (karma from the maxed leveled shard). */
const HuntingSources = () => (
  <div className="space-y-2">
    <Sources lines={UNIVERSAL_HUNTING_FORTUNE} total={MAX_HUNTING_FORTUNE} totalLabel="Universal fortune total (Max Stats)" />
    <div>
      <div className="font-semibold text-fg-body">Rarity bonuses</div>
      <ul className="space-y-0.5">
        {RARITIES.map((rarity) => (
          <li key={rarity} className="flex justify-between gap-3">
            <span className="capitalize">
              {rarity}
              <span className="text-fg-meta"> {KARMA[rarity]?.shard ?? "none"}</span>
            </span>
            <span className="shrink-0 text-fg-body tabular-nums">
              +{MAX_KARMA_FORTUNE[rarity]} → {MAX_HUNTING_FORTUNE + MAX_KARMA_FORTUNE[rarity]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  </div>
);

/** The only fortune that counts on Critter Safari shards, by source. */
const SafariSources = () => (
  <div className="space-y-2">
    <p>Critter Safari shards get only this: no other Hunting Fortune, no karma.</p>
    <Sources
      lines={SAFARI_HUNTING_FORTUNE.map(({ bonus, source, alwaysOn }) => ({ bonus, source, note: alwaysOn ? undefined : "(when active)" }))}
      total={MAX_SAFARI_HUNTING_FORTUNE}
      totalLabel="Always-on total (Max Stats)"
    />
  </div>
);

/** Hunting Fortune / Safari Hunting Fortune (Ironman): a number ≥ 0, empty = 0, with its Sources. */
const FortuneField = ({ field, label, sources }: { field: "hunterFortune" | "safariFortune"; label: string; sources: ReactNode }) => {
  const { form, update } = useCalculator();
  return (
    <div className="flex min-h-8 min-w-0 items-center gap-2 pointer-coarse:min-h-11">
      <NumberField label={label} value={form[field] ?? 0} onChange={(value) => update({ [field]: value ?? 0 })} min={0} emptyValue={0} step={1} />
      <span className="text-secondary text-fg-meta">Sources</span>
      <InfoHint title={`${label} sources`} label={`Where ${label} comes from`} width={300} guide="rates">
        {sources}
      </InfoHint>
    </div>
  );
};

/** Shard Levels: a 3-column grid (Ironman nine, Normal Crocodile); a name opens the shard's sheet (its description). */
const LevelGrid = () => {
  const { form, update, labels } = useCalculator();
  return (
    <div className="grid grid-cols-3 gap-x-1.5 gap-y-2">
      {levelItems(form.ironManView).map(({ key, label, shardId }) => {
        const level = form[key] ?? 0;
        const shard = labels[shardId];
        return (
          <div key={key} className="min-w-0 space-y-0.5">
            <div className="flex min-w-0">
              {shard ? (
                <ShardLabel shard={{ id: shardId, ...shard }} size="s" icon={false} truncate />
              ) : (
                <span className="text-meta text-fg-meta">{label}</span>
              )}
            </div>
            <Dropdown
              label={`${label} level`}
              width={128}
              className="w-full justify-between gap-1 px-1.5 pointer-coarse:h-11"
              button={<span className="truncate tabular-nums">Level {level}</span>}
            >
              {(close) =>
                SHARD_LEVELS.map((l) => (
                  <MenuItem
                    key={l}
                    checked={level === l}
                    onSelect={() => {
                      update({ [key]: l });
                      close();
                    }}
                  >
                    Level {l}
                  </MenuItem>
                ))
              }
            </Dropdown>
          </div>
        );
      })}
    </div>
  );
};

/** Kraken Shard: Kuudra Tier (+ the import badge), coins / hr ("Empty = ignore key cost"), Custom Kuudra Completion Time. */
const KrakenFields = () => {
  const { form, update, shared } = useCalculator();
  const moneyNote = useId();
  const runTime = useId();
  const tier = KUUDRA_TIERS.find((t) => t.value === form.kuudraTier) ?? KUUDRA_TIERS[0];
  return (
    <div className="space-y-1.5">
      {/* The import's badge is about the player's own form: not on a shared link's values. */}
      <FieldRow label="Kuudra Tier" extra={shared ? undefined : <ImportBadge field="kuudraTier" />}>
        <Dropdown label="Kuudra Tier" width={140} className="w-28 justify-between pointer-coarse:h-11" button={<span>{tier.label}</span>}>
          {(close) =>
            KUUDRA_TIERS.map((t) => (
              <MenuItem
                key={t.value}
                checked={t.value === form.kuudraTier}
                onSelect={() => {
                  update({ kuudraTier: t.value });
                  close();
                }}
              >
                {t.label}
              </MenuItem>
            ))
          }
        </Dropdown>
      </FieldRow>
      <div>
        <NumberField
          label="Money per Hour"
          value={moneySet(form.moneyPerHour) ? form.moneyPerHour : null}
          // Empty (or 0, which a reload always read as empty) ignores the key cost: Infinity, as today.
          onChange={(value) => update({ moneyPerHour: value === null || value <= 0 ? Infinity : value })}
          format="coins"
          min={0}
          unit="coins / hr"
          placeholder="200k, 2.5m, 2b..."
          width="w-full"
          className="flex w-full"
          aria-describedby={moneyNote}
        />
        <p id={moneyNote} className="mt-1 text-meta text-fg-meta">
          Empty = ignore key cost
        </p>
      </div>
      <SettingSwitchRow
        label="Custom Kuudra Completion Time"
        checked={form.customKuudraTime ?? false}
        onChange={(on) => update(on ? { customKuudraTime: true } : { customKuudraTime: false, kuudraTimeSeconds: null })}
        className="px-0"
      />
      {form.customKuudraTime && (
        <FieldRow label="Time per Run" htmlFor={runTime}>
          <NumberField
            id={runTime}
            label="Time per Run"
            value={form.kuudraTimeSeconds}
            onChange={(value) => update({ kuudraTimeSeconds: value })}
            integer
            min={1}
            step={1}
            unit="s / run"
            placeholder={form.kuudraTier === "none" ? "0" : form.kuudraTier === "t5" ? "100" : "60"}
            width="w-28"
          />
        </FieldRow>
      )}
    </div>
  );
};

/** Craft Penalty: seconds per craft (Ironman) or coins per craft (Normal); empty = the profile's default. */
const CraftField = () => {
  const { form, update } = useCalculator();
  const ironMan = form.ironManView;
  const unit = useId();
  return (
    <div className="flex min-h-8 min-w-0 items-center gap-2 pointer-coarse:min-h-11">
      <NumberField
        label="Craft Penalty"
        value={form.craftPenalty ?? defaultCraftPenalty(ironMan)}
        onChange={(value) => update({ craftPenalty: value ?? defaultCraftPenalty(ironMan) })}
        min={0}
        emptyValue={defaultCraftPenalty(ironMan)}
        width="w-20"
        aria-describedby={unit}
      />
      <span id={unit} className="min-w-0 truncate text-secondary text-fg-meta">
        {ironMan ? "seconds per craft" : "coins per craft"}
      </span>
      <InfoHint title="Craft Penalty" label="About Craft Penalty">
        The {ironMan ? "time (in seconds)" : "coin cost"} added for each fusion. Higher values make the calculator favour fewer crafts.
      </InfoHint>
    </div>
  );
};

/** D15: custom rates / prices are set on the Shards page; the row only says how many and where. A shared view: the link's (the banner's words). */
const CustomFields = ({ count }: { count: number }) => {
  const { form, shared } = useCalculator();
  const ironMan = form.ironManView;
  if (shared) return <p className="text-secondary text-fg-muted">{ironMan ? SHARED_NOTES.customRates(count) : SHARED_NOTES.customPrices(count)}</p>;
  return (
    <p className="text-secondary text-fg-muted">
      {count.toLocaleString("en-US")} {count === 1 ? "shard uses" : "shards use"} your own {ironMan ? "rate" : "price"}, set on the{" "}
      <Link to="/shards" className={LINK}>
        Shards page
      </Link>
      . The calculator uses {count === 1 ? "it" : "them"} instead of the {ironMan ? "calculated rates" : "Bazaar prices"}.
    </p>
  );
};

/** D15: the "?" after the neutral "custom" pill. */
export const CustomHint = () => {
  const { form } = useCalculator();
  const ironMan = form.ironManView;
  return (
    <InfoHint
      title={ironMan ? "Custom rates" : "Custom prices"}
      label={ironMan ? "Where custom rates come from" : "Where custom prices come from"}
      width={280}
      guide="shards"
    >
      Set on the{" "}
      <Link to="/shards" className={LINK}>
        Shards page
      </Link>
      : these shards use your own {ironMan ? "rate per hour instead of the calculated one" : "price instead of the Bazaar's"}.
    </InfoHint>
  );
};

export const SectionFields = ({ section, custom }: { section: RailSection; custom: number }) => {
  const { form, update } = useCalculator();
  switch (section) {
    case "fortune":
      return <FortuneField field="hunterFortune" label="Hunting Fortune" sources={<HuntingSources />} />;
    case "safari":
      return <FortuneField field="safariFortune" label="Safari Hunting Fortune" sources={<SafariSources />} />;
    case "levels":
      return <LevelGrid />;
    case "kraken":
      return <KrakenFields />;
    case "craft":
      return <CraftField />;
    case "exclude":
      return (
        <div>
          <SettingSwitchRow label="Exclude Chameleon" checked={form.excludeChameleon} onChange={(on) => update({ excludeChameleon: on })} className="px-0" />
          <SettingSwitchRow label="Exclude Wooden Bait" checked={form.noWoodenBait} onChange={(on) => update({ noWoodenBait: on })} className="px-0" />
        </div>
      );
    case "custom":
      return <CustomFields count={custom} />;
  }
};
