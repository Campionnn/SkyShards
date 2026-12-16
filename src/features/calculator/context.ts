import { createContext, useContext, type Dispatch, type SetStateAction } from "react";
import type { ToolLayoutMode } from "../../components/ui";
import type { CalculationOutcome } from "../../pages/calculator/calculations";
import type { CalculationFormData } from "../../schemas";
import type { WorkerProgress } from "../../services";
import type { RecipeOverride, Shard } from "../../types/types";
import type { ProfileType } from "../../utilities";
import type { CustomOffer } from "../share/adopt";
import type { SharedSession } from "../share/sharedSession";
import type { Target } from "./targets";
import type { TargetActions } from "./useTargetActions";

// The Calculator page's contract (P5 build, docs/revamp/calculator-revamp.md §4): the shell (CalculatorShell, lead)
// provides it; the settings column (`settings/`, lane rail), the results blocks (`results/`, lane results) and the tree /
// inspector / steps (`tree/`, lane tree) read it through `useCalculator()`. Lanes derive their own views (KPI numbers,
// materials, tree rows, ways) from `outcome` with the pure helpers in `outcome.ts` and their own files. Target-list edits go
// through `targetActions` (Undo toasts, decision 18), never by writing the form's target fields.

/** What the results column shows. */
export type CalculatorStatus =
  /** No target. */
  | "empty"
  /** A target, no result yet (first run, or the result of the other mode is gone): bones. */
  | "loading"
  /** The last run failed and nothing is shown (never the empty state for an error). */
  | "error"
  /** A result, up to date. */
  | "result"
  /** A result while its replacement is scheduled or running (`slow` = visibly: the 2 px line). */
  | "recalc";

export interface CalculatorInventory {
  /** Every owned shard (Manage Inventory), id → count. */
  owned: ReadonlyMap<string, number>;
  /** What the shown result was planned against: an optimizer step's own inventory (B16) while its target is shown, else `owned`. */
  forResult: ReadonlyMap<string, number>;
  /** Owned attribute levels as fused counts, id → count (remaining-to-max, "Add all unfinished"). */
  attributes: ReadonlyMap<string, number>;
  /** Shards not to use ("Don't use <Shard>" / Manage Inventory's eye). */
  disabled: ReadonlySet<string>;
  setDisabled: (next: Set<string>) => void;
}

/**
 * A shared link opened at /c/<code> or /s/<id> (S8, docs/revamp/share-links.md §4): the page shows the link's inputs,
 * recalculated, in memory — nothing is saved while it is open.
 */
export interface SharedView {
  /** The decoded link: its calculator state, the banner's meta line and notes. */
  session: SharedSession;
  /** "Also take their 12 custom rates (replaces your 4)", or null when the link has none for its profile. */
  customOffer: CustomOffer | null;
  /** "Use in my calculator": writes the link's targets, settings and pins (+ its custom rates/prices with the tick) into the player's own calculator with an Undo toast, then opens "/". */
  adopt: (takeCustom: boolean) => void;
  /** The tick under the banner's buttons (off at first): one state for the banner's and the phone bar's "Use in my calculator". */
  takeCustom: boolean;
  setTakeCustom: (on: boolean) => void;
  /** The banner has scrolled out of view: only then the phone bar's button becomes "Use in my calculator" (never two primaries on one screen). */
  bannerOut: boolean;
  /** How many shards use the link's custom rates (Ironman) or prices (the form's price source): the settings' Custom row. */
  customCount: number;
}

export interface CalculatorApi {
  // ─── Shared link ─────────────────────────────────────────────────────────────────────────────────────────────
  /**
   * Set while a shared link is open (shared view): no Share button, no Import entry or import badges, no Auto Save footer;
   * the form, targets, pins and Use Inventory live in memory and nothing of the calculation is written (Use Inventory uses
   * the viewer's own inventory, read-only; Manage Inventory still edits it, as on every page). Null on the player's own calculator.
   */
  shared: SharedView | null;

  // ─── Form ────────────────────────────────────────────────────────────────────────────────────────────────────
  /** The live form (settings; its target fields are a projection of `targets`). */
  form: CalculationFormData;
  /**
   * A settings edit (fortune, Safari, levels, Kuudra, craft penalty, excludes, profile, Use Instant Buy Prices): writes the
   * form and recalculates (300 ms debounce, like today). Never for the target fields.
   */
  update: (patch: Partial<CalculationFormData>) => void;
  /** Recalculate with the current form (after "Value of spare shards" or anything else read when a run starts). */
  recalculate: () => void;
  saveEnabled: boolean;
  setSaveEnabled: (enabled: boolean) => void;
  /** First visit (D8): the settings column shows Choose Profile (`FirstRunCard`) instead of the import entry. */
  firstRun: boolean;
  /** Choose Profile's pick (or its ✕ = the current one): records it and recalculates in that profile. */
  chooseProfile: (profile: ProfileType) => void;

  // ─── Targets ─────────────────────────────────────────────────────────────────────────────────────────────────
  /** The target list in pick order (ids + quantities); [] = the empty state. */
  targets: Target[];
  /** Every list edit, with the Undo toasts and rules of decision 18 (never write the form's target fields). */
  targetActions: TargetActions;
  /** Each owned attribute not maxed yet at remaining-to-max, in shard order ("Add all unfinished (N)"); [] without attributes. */
  unfinished: Target[];

  // ─── Shards ──────────────────────────────────────────────────────────────────────────────────────────────────
  /** Every shard (pickers, levels); [] until loaded. */
  shards: Shard[];
  byId: ReadonlyMap<string, Shard>;
  /**
   * Id → name + rarity for `ShardLabel shard={{ id, ...labels[id] }}`: one table for the whole visit. Never pass a result's
   * `data.shards` to labels (a new table per recalculation; React 19 dev's render log diffs it into memory, S3).
   */
  labels: Readonly<Record<string, Pick<Shard, "name" | "rarity">>>;

  // ─── Inventory ───────────────────────────────────────────────────────────────────────────────────────────────
  useInventory: boolean;
  /** Turns Use Inventory on / off and recalculates (the other mode's result stays up until the new one lands). */
  setUseInventory: (on: boolean) => void;
  inventory: CalculatorInventory;
  openManageInventory: () => void;
  /** Optimize Inventory needs owned shards and attribute levels (else disabled with that reason). */
  canOptimize: boolean;
  openOptimizer: () => void;

  // ─── Result ──────────────────────────────────────────────────────────────────────────────────────────────────
  status: CalculatorStatus;
  /** The run in flight has taken > 150 ms: show the recalculating line (status "recalc") or the loading progress. */
  slow: boolean;
  /** A run is scheduled or running (`aria-busy` on the results; e2e waits on it). */
  pending: boolean;
  /** Worker progress of the run in flight (single target runs report %; others a message only). */
  progress: WorkerProgress | null;
  /** The failed run's error (status "error"). */
  error: Error | null;
  /** "Try again": reruns the last scheduled form. */
  retry: () => void;
  /** The shown outcome (kept while recalculating); null with status empty / loading / error. */
  outcome: CalculationOutcome | null;
  /** The form the shown outcome came from (its `ironManView` decides the units: time or coins). */
  outcomeForm: CalculationFormData | null;
  /** The targets the shown outcome was calculated for, in list order (tabs, per-target numbers). */
  outcomeTargets: Target[];
  /** Whether the shown outcome used the inventory (Use Inventory was on for it). */
  outcomeUsedInventory: boolean;
  /** The shown outcome's profile: true = Ironman (time), false = Normal (coins). */
  ironManView: boolean;

  // ─── Pinned recipes ──────────────────────────────────────────────────────────────────────────────────────────
  /** Pinned recipes in pin order (`recipe: null` = farm / buy it); saved in `recipe_overrides`; changing them recalculates. */
  overrides: RecipeOverride[];
  setOverrides: Dispatch<SetStateAction<RecipeOverride[]>>;
  /** "Alternatives (N)": today's Active Alternatives dialog (lives in the shell so it survives recalculations). */
  openActiveAlternatives: () => void;

  // ─── Layout ──────────────────────────────────────────────────────────────────────────────────────────────────
  /** From the content column's width: < 48 rem stack (phone), < 69 rem two columns (inspector in the row), else three zones (inspector rail). */
  layout: ToolLayoutMode;
}

export const CalculatorContext = createContext<CalculatorApi | null>(null);

export const useCalculator = (): CalculatorApi => {
  const api = useContext(CalculatorContext);
  if (!api) throw new Error("useCalculator outside the calculator page");
  return api;
};
