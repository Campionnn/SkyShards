import { useId, type ReactNode } from "react";
import { InfoHint, Switch } from "../ui";

/**
 * A settings row inside a dialog: the label (clickable, it toggles), its "?" explanation, and the
 * switch at the end of the row, where the legacy ToggleSwitch had it. The InfoHint stays outside the
 * <label> so pressing "?" doesn't toggle the switch too.
 */
export const SwitchRow = ({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (checked: boolean) => void; hint?: ReactNode }) => {
  const id = useId();
  return (
    <div className="flex min-h-8 items-center gap-1.5">
      <label htmlFor={id} className="cursor-pointer text-body font-medium text-fg-body">
        {label}
      </label>
      {hint !== undefined && (
        <InfoHint title={label} label={`About ${label}`}>
          {hint}
        </InfoHint>
      )}
      <Switch id={id} label={label} checked={checked} onChange={onChange} className="ml-auto" />
    </div>
  );
};
