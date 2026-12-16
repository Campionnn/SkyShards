import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn, KitButton, MobileActionBar } from "../../components/ui";
import { ShareButton } from "../share/ShareButton";
import { SHARED_TEXT } from "../share/shareText";
import { useCalculator } from "./context";
import { costText } from "./format";

// The phone's bottom bar (mockup-spec §3, approved labels): the hero number ("49 sec per shard" · "20 min total"; 2+
// targets "24 min total" · "3 targets"), Share (an icon button, S8; not in a shared view), and one jump: "Fusion Tree ↓"
// until the results' top has scrolled off, then "Targets ↑" (back to "Add a shard"). In a shared link's view, once its
// banner has scrolled out of view, the jump gives way to the primary "Use in my calculator" (share review, second pass:
// never two primaries on one screen). Docked above the adhesion ad (MobileActionBar publishes the page inset).

const heroOf = (api: ReturnType<typeof useCalculator>) => {
  const { outcome, outcomeTargets, ironManView, status } = api;
  if (!outcome || (status !== "result" && status !== "recalc")) return null;
  const { totalTime, totalShardsProduced } = outcome.result;
  if (outcomeTargets.length > 1) return { main: costText(totalTime, ironManView), unit: "total", second: `${outcomeTargets.length} targets` };
  return {
    main: totalShardsProduced > 0 ? costText(totalTime / totalShardsProduced, ironManView) : "—",
    unit: "per shard",
    second: `${costText(totalTime, ironManView)} total`,
  };
};

export const PhoneBar = () => {
  const api = useCalculator();
  const { status, ironManView, slow, shared } = api;
  const [past, setPast] = useState(false);
  useEffect(() => {
    const on = () => {
      const results = document.getElementById("calc-results");
      if (results) setPast(results.getBoundingClientRect().top < 8);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, [status]);
  const hero = heroOf(api);
  const up = past || !hero;
  const jump = () => {
    if (up) {
      const search = document.querySelector<HTMLElement>("[data-target-search]");
      search?.scrollIntoView({ block: "center", behavior: "smooth" });
      search?.focus({ preventScroll: true });
    } else {
      const tree = document.getElementById("calc-tree") ?? document.getElementById("calc-results");
      tree?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  };
  return (
    <MobileActionBar label="Result summary">
      {/* Two lines so Normal's coin amounts fit at 390: the hero, then the total. */}
      <div className="flex min-w-0 flex-1 flex-col justify-center">
        {hero ? (
          <>
            <span className="truncate leading-tight">
              <span className={cn("text-title font-semibold tabular-nums", ironManView ? "text-time" : "text-coin")}>{hero.main}</span>{" "}
              <span className="text-secondary text-fg-muted">{hero.unit}</span>
            </span>
            <span className="truncate text-meta tabular-nums text-fg-meta">{status === "recalc" && slow ? "Recalculating…" : hero.second}</span>
          </>
        ) : (
          <span className={cn("text-body", status === "error" ? "text-problem" : "text-fg-muted")}>
            {status === "loading" ? "Calculating…" : status === "error" ? "Calculation failed" : "Pick a shard"}
          </span>
        )}
      </div>
      {/* Renders nothing in a shared view (the address bar already holds the link). */}
      <ShareButton variant="icon" />
      {shared?.bannerOut ? (
        <KitButton variant="primary" size="touch" data-shared-use="bar" onClick={() => shared.adopt(shared.takeCustom)}>
          {SHARED_TEXT.use}
        </KitButton>
      ) : (
        <KitButton size="touch" onClick={jump}>
          {up ? (
            <>
              Targets <ArrowUp aria-hidden />
            </>
          ) : (
            <>
              Fusion Tree <ArrowDown aria-hidden />
            </>
          )}
        </KitButton>
      )}
    </MobileActionBar>
  );
};
