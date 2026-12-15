import { useRef, type Ref } from "react";
import { X } from "lucide-react";
import { IconButton, KitInput, cn } from "../../components/ui";

const assignRef = <T,>(ref: Ref<T> | undefined, value: T | null) => {
  if (typeof ref === "function") ref(value);
  else if (ref) ref.current = value;
};

/** Today's filter ("Filter recipes..."), with a clear button (focus stays in the field); Escape clears; 44 px on touch. */
export const FilterField = ({
  value,
  onChange,
  className,
  inputRef,
}: {
  value: string;
  onChange: (text: string) => void;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
}) => {
  const input = useRef<HTMLInputElement | null>(null);
  return (
    <div className={cn("relative min-w-0", className)}>
      <KitInput
        ref={(node) => {
          input.current = node;
          assignRef(inputRef, node);
        }}
        type="search"
        aria-label="Filter recipes"
        placeholder="Filter recipes..."
        value={value}
        data-recipes-filter
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !value) return;
          e.preventDefault();
          onChange("");
        }}
        className="w-full pr-8 pointer-coarse:h-11 pointer-coarse:pr-11 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <IconButton
          aria-label="Clear the filter"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
          className="absolute top-0.5 right-0.5 size-7 pointer-coarse:size-10"
        >
          <X />
        </IconButton>
      )}
    </div>
  );
};
