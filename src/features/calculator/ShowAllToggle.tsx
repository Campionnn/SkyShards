import { cn, LinkButton } from "../../components/ui";

// "Show all" / "Show fewer" at the TOP of a long list (owner, 2026-12-14: "move the 'show all' to the top … clicking that and
// then having all the way down to close it again is weird"): the toggle sits in the list's heading, where the count already
// shows, so the words stay short; the accessible name carries the count ("Show all 44 targets").

export const ShowAllToggle = ({
  all,
  total,
  noun,
  onToggle,
  className,
}: {
  /** Every row shows (the toggle reads "Show fewer"). */
  all: boolean;
  total: number;
  /** "target", "shard": the accessible name's noun (plural added). */
  noun: string;
  onToggle: () => void;
  className?: string;
}) => (
  <LinkButton
    aria-expanded={all}
    aria-label={all ? `Show fewer ${noun}s` : `Show all ${total.toLocaleString("en-US")} ${noun}s`}
    data-show-all
    onClick={onToggle}
    className={cn("shrink-0 whitespace-nowrap text-secondary pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center", className)}
  >
    {all ? "Show fewer" : "Show all"}
  </LinkButton>
);
