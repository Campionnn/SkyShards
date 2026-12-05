import { Tooltip } from "../ui";
import { MAX_HUNTING_FORTUNE, MAX_SAFARI_HUNTING_FORTUNE, SAFARI_HUNTING_FORTUNE, UNIVERSAL_HUNTING_FORTUNE } from "../../services/rateModel";

/** Hunting Fortune from every universal source; "Max Stats" sets the form to this. */
export const MAX_HUNTER_FORTUNE = MAX_HUNTING_FORTUNE;

/** Safari Hunting Fortune from always-on gear; "Max Stats" sets the form to this. */
export const MAX_SAFARI_FORTUNE = MAX_SAFARI_HUNTING_FORTUNE;

/** Extra fortune per rarity from the maxed leveled shard that grants it. */
const RARITY_BONUSES = [
  { rarity: "Common", color: "text-rarity-common", bonus: 26, shard: "Newt" },
  { rarity: "Uncommon", color: "text-rarity-uncommon", bonus: 26, shard: "Salamander" },
  { rarity: "Rare", color: "text-rarity-rare", bonus: 13, shard: "Lizard King" },
  { rarity: "Epic", color: "text-rarity-epic", bonus: 13, shard: "Leviathan" },
  { rarity: "Legendary", color: "text-rarity-legendary", bonus: 0, shard: "" },
];

/** Where Hunting Fortune comes from, and the per-rarity totals at max. */
export const HunterFortuneTooltip = () => (
  <Tooltip
    shardName="Hunting Fortune"
    rarity="legendary"
    title=""
    showRomanNumerals={false}
    content={
      <div className="space-y-2">
        <div className="text-slate-200 font-semibold">Sources</div>
        <ul className="space-y-0.5">
          {UNIVERSAL_HUNTING_FORTUNE.map(({ bonus, source }) => (
            <li key={source}>
              <span className="font-semibold">+{bonus}</span> <span className="text-slate-300">{source}</span>
            </li>
          ))}
        </ul>
        <div className="h-px bg-white/10"></div>
        <div className="text-slate-300">
          Universal fortune total: <span className="text-amber-300 font-semibold">{MAX_HUNTER_FORTUNE}</span>
        </div>

        <div className="text-slate-200 font-semibold pt-1">Rarity bonuses</div>
        <ul className="pl-0 space-y-0.5 text-xs">
          {RARITY_BONUSES.map(({ rarity, color, bonus, shard }) => (
            <li key={rarity} className="flex items-center justify-between">
              <span>
                <span className={`font-semibold ${color}`}>+{bonus}</span> <span className={color}>{rarity}</span>
              </span>
              <span className="text-slate-400">{shard}</span>
            </li>
          ))}
        </ul>

        <div className="text-slate-200 font-semibold pt-1">Totals</div>
        <ul className="pl-0 space-y-0.5 text-xs">
          {RARITY_BONUSES.map(({ rarity, color, bonus }) => (
            <li key={rarity} className="flex items-center justify-between">
              <span className={color}>{rarity}</span>
              <span className={`${color} font-semibold`}>{MAX_HUNTER_FORTUNE + bonus}</span>
            </li>
          ))}
        </ul>
      </div>
    }
  />
);

/** The only fortune that counts on Critter Safari shards, by source. */
export const SafariFortuneTooltip = () => (
  <Tooltip
    shardName="Safari Hunting Fortune"
    rarity="legendary"
    title=""
    showRomanNumerals={false}
    content={
      <div className="space-y-2">
        <div className="text-slate-300">Critter Safari shards get only this: no other Hunting Fortune, no karma.</div>
        <div className="text-slate-200 font-semibold">Sources</div>
        <ul className="space-y-0.5">
          {SAFARI_HUNTING_FORTUNE.map(({ bonus, source, alwaysOn }) => (
            <li key={source}>
              <span className="font-semibold">+{bonus}</span> <span className="text-slate-300">{source}</span>
              {!alwaysOn && <span className="text-slate-400"> (when active)</span>}
            </li>
          ))}
        </ul>
        <div className="h-px bg-white/10"></div>
        <div className="text-slate-300">
          Always-on total (Max Stats): <span className="text-amber-300 font-semibold">{MAX_SAFARI_FORTUNE}</span>
        </div>
      </div>
    }
  />
);
