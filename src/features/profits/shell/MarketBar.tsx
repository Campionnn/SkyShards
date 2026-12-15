import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn, InfoHint, NumberField, Popover, Segmented, SettingSwitchRow } from "../../../components/ui";
import { DEFAULT_PROFIT_SETTINGS, type ProfitSettings } from "../../../components/profit/profitSettings";
import { TAX_PRESETS } from "../../../components/profit/tax";
import type { BuyMode, SellMode } from "../../../services";
import { useProfits, type ProfitsMarket } from "../context";
import { BottomSheet } from "./BottomSheet";
import { BUY_OPTIONS, customPricesText, HELP, modeText, plainNumber, SELL_OPTIONS } from "./text";

// The market bar (approved mockup, spec §1.2 / §2). Desktop: "Buy inputs via" / "Sell via" in the open (the most changed
// settings), everything else behind ONE summary button that shows what differs from the defaults and opens a Popover.
// Phone: one 44 px "Market" button opening a bottom sheet with every setting, the modes first. Every setting keeps today's
// label, default, help text (in an InfoHint) and validation (NumberField: junk isn't taken, negatives are held at 0).

type Update = (changes: Partial<ProfitSettings>) => void;

/** One settings row: label + hint left, the control right (patterns.md §6). */
const Row = ({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children: ReactNode }) => (
  <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 px-1 pointer-coarse:min-h-11">
    <label htmlFor={htmlFor} className="text-body text-fg-body">
      {label}
    </label>
    {hint != null && (
      <InfoHint title={label} label={`About ${label}`}>
        {hint}
      </InfoHint>
    )}
    <div className="ml-auto flex items-center">{children}</div>
  </div>
);

const Separator = () => <div role="separator" className="mx-1 my-1.5 h-px bg-line" />;

/** Every market setting (the popover's / sheet's body); `modes` adds Buy inputs via / Sell via first (phones). */
const MarketPanel = ({ market, settings, update, modes }: { market: ProfitsMarket; settings: ProfitSettings; update: Update; modes: boolean }) => {
  const id = useId();
  const preset = TAX_PRESETS.find((p) => p.percent === settings.taxPercent);
  return (
    <div className={cn("space-y-0.5", modes ? "p-3" : "p-1.5")}>
      {modes && (
        <>
          <Row label="Buy inputs via">
            <Segmented<BuyMode> label="Buy inputs via" value={settings.buyMode} onChange={(buyMode) => update({ buyMode })} options={BUY_OPTIONS} />
          </Row>
          <Row label="Sell via">
            <Segmented<SellMode> label="Sell via" value={settings.sellMode} onChange={(sellMode) => update({ sellMode })} options={SELL_OPTIONS} />
          </Row>
          <Separator />
        </>
      )}
      <Row
        label="Bazaar tax"
        hint={
          <ul className="space-y-1">
            {TAX_PRESETS.map((p) => (
              <li key={p.label}>{p.title}</li>
            ))}
          </ul>
        }
      >
        <Segmented<string>
          label="Bazaar tax"
          value={preset ? String(preset.percent) : "custom"}
          onChange={(value) => update({ taxPercent: Number(value) })}
          options={TAX_PRESETS.map((p) => ({ value: String(p.percent), label: p.label, title: p.title }))}
        />
      </Row>
      <Row label="Your tax" hint={HELP.tax} htmlFor={`${id}-tax`}>
        <NumberField
          id={`${id}-tax`}
          label="Your tax"
          value={settings.taxPercent}
          onChange={(value) => update({ taxPercent: Math.min(value ?? DEFAULT_PROFIT_SETTINGS.taxPercent, 100) })}
          unit="%"
          min={0}
          max={100}
          step={0.125}
          width="w-24"
        />
      </Row>
      {market.mayorTaxSource && (
        <SettingSwitchRow
          label={`${market.mayorTaxSource}'s QUAD TAXES (×4)`}
          checked={settings.applyMayorTax}
          onChange={(applyMayorTax) => update({ applyMayorTax })}
          hint={HELP.mayor}
        />
      )}
      <Row label="Effective" hint={HELP.effective}>
        <span className={cn("px-1 text-body tabular-nums", market.taxMultiplier > 1 ? "text-warn" : "text-fg")}>{plainNumber(market.effectiveTax)}%</span>
      </Row>
      <Separator />
      <Row label="Market share" hint={HELP.share} htmlFor={`${id}-share`}>
        <NumberField
          id={`${id}-share`}
          label="Market share"
          value={settings.marketSharePercent}
          onChange={(value) => update({ marketSharePercent: Math.min(value ?? DEFAULT_PROFIT_SETTINGS.marketSharePercent, 100) })}
          unit="%"
          min={0}
          max={100}
          step={1}
          width="w-24"
        />
      </Row>
      <Row label="Min. volume" hint={HELP.minVolume} htmlFor={`${id}-volume`}>
        <NumberField
          id={`${id}-volume`}
          label="Min. volume"
          value={settings.minVolume}
          onChange={(value) => update({ minVolume: value ?? 0 })}
          emptyValue={0}
          unit="/h"
          min={0}
          step={10}
          width="w-24"
        />
      </Row>
      <Separator />
      <SettingSwitchRow
        label="Use my price overrides"
        checked={settings.useOverrides}
        onChange={(useOverrides) => update({ useOverrides })}
        hint={HELP.overrides}
      />
    </div>
  );
};

/** "key value": the value in select-fg when it differs from the default (Greenhouse FieldText). */
const KeyValue = ({ k, v, changed }: { k: string; v: string; changed: boolean }) => (
  <span className="whitespace-nowrap">
    <span className="text-fg-meta">{k}</span> <span className={changed ? "text-select-fg" : "text-fg"}>{v}</span>
  </span>
);

const Dot = () => (
  <span aria-hidden className="text-fg-meta">
    ·
  </span>
);

/** The player's price overrides that change a price on this page (0 while they are switched off): "· N custom prices". */
const customCount = (market: ProfitsMarket, settings: ProfitSettings) => (settings.useOverrides ? (market.loaded?.buyOverrides.size ?? 0) : 0);

/** "Tax 1.25 % · Share 10 % · Min. volume 0", + "Derpy ×4" (warn) while it applies, + "N custom prices", + "overrides off". */
const SummaryText = ({ market, settings }: { market: ProfitsMarket; settings: ProfitSettings }) => {
  const d = DEFAULT_PROFIT_SETTINGS;
  const derpy = market.taxMultiplier > 1 && market.mayorTaxSource;
  const custom = customCount(market, settings);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
      <KeyValue k="Tax" v={`${plainNumber(settings.taxPercent)} %`} changed={settings.taxPercent !== d.taxPercent} />
      <Dot />
      <KeyValue k="Share" v={`${plainNumber(settings.marketSharePercent)} %`} changed={settings.marketSharePercent !== d.marketSharePercent} />
      <Dot />
      <KeyValue k="Min. volume" v={plainNumber(settings.minVolume)} changed={settings.minVolume !== d.minVolume} />
      {derpy && (
        <>
          <Dot />
          <span className="whitespace-nowrap text-warn">{market.mayorTaxSource} ×4</span>
        </>
      )}
      {custom > 0 && (
        <>
          <Dot />
          <span className="whitespace-nowrap text-fg">{customPricesText(custom)}</span>
        </>
      )}
      {!settings.useOverrides && (
        <>
          <Dot />
          <span className="whitespace-nowrap text-select-fg">overrides off</span>
        </>
      )}
    </span>
  );
};

const Chevron = ({ open, className }: { open: boolean; className?: string }) => (
  <ChevronDown
    aria-hidden
    className={cn("shrink-0 text-fg-meta transition-transform duration-(--duration-ink) ease-snappy", open && "rotate-180", className)}
  />
);

/** Desktop: the modes in the open + the summary button (Popover). */
export const MarketBar = () => {
  const { market, settings, update } = useProfits();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  // First focus = the first control (the pressed tax preset), not its "?" (audit P2-4). The Popover places itself first
  // (hidden until then), so this waits for a frame in which the preset can take focus.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    let frame = 0;
    let tries = 0;
    const focusFirst = () => {
      const box = panel.current;
      if (box?.contains(document.activeElement)) return;
      const group = box?.querySelector('[role="group"]');
      const button = group?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? group?.querySelector<HTMLButtonElement>("button");
      button?.focus({ preventScroll: true });
      if (button && document.activeElement === button) return;
      if (++tries < 30) frame = requestAnimationFrame(focusFirst);
    };
    frame = requestAnimationFrame(focusFirst);
    return () => cancelAnimationFrame(frame);
  }, [open]);
  return (
    <div data-prf-market className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
      <div className="flex items-center gap-2">
        <span className="text-secondary whitespace-nowrap text-fg-muted">Buy inputs via</span>
        <Segmented<BuyMode> label="Buy inputs via" value={settings.buyMode} onChange={(buyMode) => update({ buyMode })} options={BUY_OPTIONS} />
      </div>
      <div className="flex items-center gap-2">
        <span className="text-secondary whitespace-nowrap text-fg-muted">Sell via</span>
        <Segmented<SellMode> label="Sell via" value={settings.sellMode} onChange={(sellMode) => update({ sellMode })} options={SELL_OPTIONS} />
      </div>
      <button
        ref={setAnchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={HELP.summary}
        onClick={() => setOpen(!open)}
        className={cn(
          "focus-ring ml-auto inline-flex h-7 max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-control border bg-surface-well px-2 text-secondary font-medium text-fg transition-colors duration-(--duration-hover) hover:bg-surface-panel",
          open ? "border-select/60" : "border-line-control",
        )}
      >
        <SummaryText market={market} settings={settings} />
        <Chevron open={open} className="size-3" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} label="Market settings" width={360} align="end" initialFocus="none">
        <div ref={panel}>
          <MarketPanel market={market} settings={settings} update={update} modes={false} />
        </div>
      </Popover>
    </div>
  );
};

/** Phone: one 44 px "Market" button with the summary; the sheet holds every setting, the modes first. */
export const MarketButton = () => {
  const { market, settings, update } = useProfits();
  const [open, setOpen] = useState(false);
  const derpy = market.taxMultiplier > 1 && market.mayorTaxSource;
  const custom = customCount(market, settings);
  // Leads with the tax every profit uses (the effective one); wraps to a second line instead of clipping (audit P1-1).
  const summary = (
    <>
      {modeText(settings)} ·{" "}
      <span className={cn("whitespace-nowrap", derpy ? "text-warn" : undefined)}>
        Tax {plainNumber(market.effectiveTax)} %{derpy && ` (${market.mayorTaxSource} ×4)`}
      </span>{" "}
      · <span className="whitespace-nowrap">Share {plainNumber(settings.marketSharePercent)} %</span>
      {settings.minVolume !== 0 && (
        <>
          {" "}
          · <span className="whitespace-nowrap">Min. volume {plainNumber(settings.minVolume)}/h</span>
        </>
      )}
      {custom > 0 && (
        <>
          {" "}
          · <span className="whitespace-nowrap">{customPricesText(custom)}</span>
        </>
      )}
      {!settings.useOverrides && (
        <>
          {" "}
          · <span className="whitespace-nowrap text-select-fg">overrides off</span>
        </>
      )}
    </>
  );
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-prf-market
        className={cn(
          "focus-ring flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-control border bg-surface-well px-3 py-1.5 text-left transition-colors duration-(--duration-hover)",
          open ? "border-select/60" : "border-line-control hover:border-fg-meta",
        )}
      >
        <span className="shrink-0 text-body font-semibold text-fg">Market</span>
        <span className="min-w-0 flex-1 text-secondary text-fg-muted tabular-nums">{summary}</span>
        <Chevron open={open} className="size-4" />
      </button>
      {open && (
        <BottomSheet title="Market" onClose={() => setOpen(false)}>
          <MarketPanel market={market} settings={settings} update={update} modes />
        </BottomSheet>
      )}
    </>
  );
};
