import { useRef, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "./cn";
import { KitButton } from "./kit";
import { useToast } from "./toastContext";
import { copyText } from "../../utilities/clipboard";
import { selectText, useCopied } from "./copied";

// CopyField (components.md "Content pages": About's contact rows, export strings; replaces ContactLinks' "Copied!"). A value
// with its own Copy button right after it. Feedback is inline, where the eye already is (Greenhouse AgentGuide): the icon
// turns into a ✓ and the label says "Copied" for 2 s, and a polite live region says "Copied campionn". The button keeps its
// width (no shift) and its name ("Copy campionn": the status region alone announces the copy, once). If the browser refuses
// the clipboard, the value is selected for Ctrl+C and a toast says so.

export interface CopyFieldProps {
  /** The text copied (and shown, unless `children` shows it another way, e.g. as a mailto link). */
  value: string;
  /** How the value is named to screen readers (the button "Copy campionn", the status "Copied campionn"); default the value. */
  label?: string;
  children?: ReactNode;
  /** Show the "Copied" state until the first press (galleries, the mockup's #copied=). */
  showCopied?: boolean;
  className?: string;
  /** The value's box (e.g. a fixed width, so a column of Copy buttons lines up). */
  valueClassName?: string;
}

export const CopyField = ({ value, label = value, children, showCopied = false, className, valueClassName }: CopyFieldProps) => {
  const [copied, markCopied] = useCopied(showCopied);
  const { toast } = useToast();
  const text = useRef<HTMLSpanElement>(null);

  const copy = () =>
    copyText(value).then(markCopied, () => {
      selectText(text.current);
      toast({ title: "Couldn’t copy", description: `${label} is selected: copy it with Ctrl+C.`, variant: "error" });
    });

  return (
    <span className={cn("inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1", className)}>
      <span ref={text} className={cn("min-w-0 break-words", valueClassName)}>
        {children ?? value}
      </span>
      <KitButton onClick={() => void copy()} aria-label={`Copy ${label}`} data-copied={copied || undefined} className="min-w-22 pointer-coarse:h-11">
        {copied ? <Check aria-hidden className="text-gain" /> : <Copy aria-hidden />}
        {copied ? "Copied" : "Copy"}
      </KitButton>
      <span role="status" className="sr-only">
        {copied ? `Copied ${label}` : ""}
      </span>
    </span>
  );
};
