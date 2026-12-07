import type { CalculationFormData } from "../schemas";
import type { HypixelProfileMeta } from "../utilities";

/** The calculator form a first-time visitor starts with. */
export const DEFAULT_FORM: CalculationFormData = {
  shard: "",
  quantity: 1,
  hunterFortune: 0,
  safariFortune: 0,
  excludeChameleon: false,
  frogBonus: false,
  newtLevel: 0,
  salamanderLevel: 0,
  lizardKingLevel: 0,
  leviathanLevel: 0,
  pythonLevel: 0,
  kingCobraLevel: 0,
  seaSerpentLevel: 0,
  tiamatLevel: 0,
  crocodileLevel: 0,
  kuudraTier: "none",
  moneyPerHour: Infinity,
  customKuudraTime: false,
  kuudraTimeSeconds: null,
  noWoodenBait: false,
  ironManView: true,
  instantBuyPrices: false,
  craftPenalty: 0.8,
  materialsOnly: false,
  selectedShardKeys: [],
  shardQuantities: [],
};

/**
 * The form the calculator starts with. A saved form (Auto Save on) is layered over the defaults as it always was; a
 * field that failed validation on load keeps its default. Without one (Auto Save off, or nothing saved yet) the
 * defaults get the values the last Hypixel import applied (`meta.fields`, validated when read), which persist with
 * the import like the inventory does (A10): imported levels no longer reset to 0 on reload while the inventory stays.
 */
export const initialFormFrom = (saved: Partial<CalculationFormData> | null, meta: HypixelProfileMeta | null): CalculationFormData =>
  saved ? { ...DEFAULT_FORM, ...saved } : { ...DEFAULT_FORM, ...meta?.fields };
