import { Filter } from "lucide-react";
import { FilterDropdown, type FilterOption } from "../common/FilterDropdown";

const RARITIES: FilterOption[] = [
  { value: "all", label: "All Rarities", color: "text-violet-400" },
  { value: "common", label: "Common", color: "text-rarity-common" },
  { value: "uncommon", label: "Uncommon", color: "text-rarity-uncommon" },
  { value: "rare", label: "Rare", color: "text-rarity-rare" },
  { value: "epic", label: "Epic", color: "text-rarity-epic" },
  { value: "legendary", label: "Legendary", color: "text-rarity-legendary" },
];

export const RarityDropdown = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
  <FilterDropdown value={value} onChange={onChange} options={RARITIES} icon={Filter} accent="purple" />
);
