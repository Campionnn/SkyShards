import { LEVELED_SHARDS, fusedCountToTierLevel, type ShardLevelKey } from "../../constants";
import type { CalculationFormData } from "../../schemas";
import type { HypixelProfileMeta, ProfileType } from "../../utilities";
import type { PriceSource, YouState } from "./youStore";

/** The calculator settings that describe the player (the rest of the form is about the calculation). */
export interface ProfileStats {
  hunterFortune: number;
  safariFortune: number;
  /** The 9 hand-set attribute levels (0–10), by form field. */
  levels: Record<ShardLevelKey, number>;
  kuudraTier: CalculationFormData["kuudraTier"];
  /** Normal profile: which Bazaar price the calculator charges. */
  instantBuyPrices: boolean;
}

/** What the header profile chip shows (S-YOU-02): the player's data in counts, plus the profile and stats. */
export interface ProfileSummary {
  /** From the calculator form (`ironManView`), which is where the profile lives. */
  profileType: ProfileType;
  profileMeta: HypixelProfileMeta | null;
  /** Shards owned, summed over every type. */
  shardsOwned: number;
  /** Shard types with a count above 0. */
  shardTypes: number;
  /** Attributes with at least one shard fused. */
  attributes: number;
  /** Attributes at level 10 (their rarity's cap). */
  attributesMaxed: number;
  /** Owned shards excluded from inventory-aware calculations. */
  excludedShards: number;
  customRates: number;
  customPrices: Record<PriceSource, number>;
  stats: ProfileStats;
}

const RARITY_BY_PREFIX: Record<string, string> = { C: "common", U: "uncommon", R: "rare", E: "epic", L: "legendary" };

/** Shard ids start with their rarity's letter (C35, U17-1, L6); an id without one has no level. */
const levelOf = (shardId: string, fusedCount: number): number => {
  const rarity = RARITY_BY_PREFIX[shardId[0]?.toUpperCase() ?? ""];
  return rarity ? fusedCountToTierLevel(fusedCount, rarity) : 0;
};

export const summarizeProfile = (you: YouState, form: CalculationFormData): ProfileSummary => {
  const owned = [...you.inventory].filter(([, count]) => count > 0);
  const fused = [...you.ownedAttributes].filter(([, count]) => count > 0);
  return {
    profileType: form.ironManView ? "ironman" : "normal",
    profileMeta: you.profileMeta,
    shardsOwned: owned.reduce((sum, [, count]) => sum + count, 0),
    shardTypes: owned.length,
    attributes: fused.length,
    attributesMaxed: fused.filter(([id, count]) => levelOf(id, count) === 10).length,
    excludedShards: owned.filter(([id]) => you.disabledShards.has(id)).length,
    customRates: Object.keys(you.customRates).length,
    customPrices: { buyOrder: you.customPrices.buyOrder.size, instantBuy: you.customPrices.instantBuy.size },
    stats: {
      hunterFortune: form.hunterFortune,
      // Optional in the schema: forms saved before it existed (C2).
      safariFortune: form.safariFortune ?? 0,
      levels: Object.fromEntries(LEVELED_SHARDS.map(({ key }) => [key, form[key]])) as Record<ShardLevelKey, number>,
      kuudraTier: form.kuudraTier,
      instantBuyPrices: form.instantBuyPrices,
    },
  };
};
