import { InfoHint, Segmented } from "../../components/ui";
import type { Mode, PriceKind } from "./model";
import { subtitleText } from "./text";

// The page's header (NOTES "Header"): the h1 (today's words) with the "About this page" hint glued to its last word (today's
// subtitle, + how edits save), and at the right what you edit — Ironman Rates | Bazaar Prices, in price mode + Buy Order |
// Instant Buy (today's four labels; the default from the Calculator's profile, switching here doesn't change it). The row
// wraps under the title when narrow and clips sideways (the hint's 44 px hit area must not widen a phone page; judge P2-9).

const TITLE = "Shard Overview, Rates and Prices";
const TOUCH = "[&>button]:pointer-coarse:min-h-11";

export const Header = ({
  mode,
  source,
  onMode,
  onSource,
}: {
  mode: Mode;
  source: PriceKind;
  onMode: (mode: Mode) => void;
  onSource: (source: PriceKind) => void;
}) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 overflow-x-clip">
    {/* The hint is glued to the title's last word (never alone on a line at 390); the heading's name stays the title. */}
    <h1 aria-label={TITLE} className="min-w-0 text-hero text-fg">
      Shard Overview, Rates and{" "}
      <span className="whitespace-nowrap">
        Prices{" "}
        <InfoHint title={TITLE} label="About this page" width={320} className="align-middle font-normal" guide="shards">
          <p>{subtitleText(mode, source)}</p>
          <p className="mt-2">
            Edits save as you make them and the Calculator and Profits use them at once. Switching here doesn&apos;t change the Calculator&apos;s profile.
          </p>
        </InfoHint>
      </span>
    </h1>
    <div className="flex flex-wrap items-center gap-2">
      <Segmented<Mode>
        label="Edit"
        value={mode}
        onChange={onMode}
        options={[
          { value: "rates", label: "Ironman Rates" },
          { value: "prices", label: "Bazaar Prices" },
        ]}
        className={TOUCH}
      />
      {mode === "prices" && (
        <Segmented<PriceKind>
          label="Price source"
          value={source}
          onChange={onSource}
          options={[
            { value: "buyOrder", label: "Buy Order" },
            { value: "instantBuy", label: "Instant Buy" },
          ]}
          className={TOUCH}
        />
      )}
    </div>
  </div>
);
