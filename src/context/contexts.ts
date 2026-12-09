import { createContext, type Dispatch, type SetStateAction } from "react";
import type { CalculationFormData } from "../schemas";
import type { Shard } from "../types/types";
import type { SavedTarget } from "../utilities";

// Context objects live apart from their providers so the provider files export only
// components (react-refresh). Read them through `useCalculatorState` / `useRecipeState`.

export interface CalculatorStateContextType {
  form: CalculationFormData;
  /** The provider's state setter: a value, or a function of the latest form (the import's Undo applies over it). */
  setForm: Dispatch<SetStateAction<CalculationFormData>>;
  saveEnabled: boolean;
  setSaveEnabledState: (enabled: boolean) => void;
  /**
   * The calculator's target list (P5): shard ids + quantities in the order picked, 1…N. The source of truth for what is
   * made; the calculator page projects it onto the form's target fields (shard / quantity, or Multi-Shard's
   * materialsOnly + selectedShardKeys + shardQuantities, which older builds still read). Remembered in
   * `calculator_targets` while Auto Save is on.
   */
  targets: SavedTarget[];
  setTargets: Dispatch<SetStateAction<SavedTarget[]>>;
}

export const CalculatorStateContext = createContext<CalculatorStateContextType | undefined>(undefined);

export interface RecipeStateContextType {
  selectedShard: Shard | null;
  setSelectedShard: (shard: Shard | null) => void;
  selectedOutputShard: Shard | null;
  setSelectedOutputShard: (shard: Shard | null) => void;
}

export const RecipeStateContext = createContext<RecipeStateContextType | undefined>(undefined);
