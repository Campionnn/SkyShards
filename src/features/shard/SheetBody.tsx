import type { ReactNode } from "react";
import { cn } from "../../components/ui/cn";
import { SECTION_ORDER, balance, type SheetKey } from "./sheetFormat";
import { SectionLevelContext } from "./sheetHooks";
import { LineSection, MarketSection, OverviewSection, PriceSection, RateSection, RecipesSection, YoursSection, type SectionProps } from "./SheetSections";

/** Rough heights (in rows) for the two-column split. */
const estimate = (key: SheetKey, { data }: SectionProps): number => {
  switch (key) {
    case "overview":
      return 5 + (data.overview?.howToGet.length ?? 0);
    case "rate":
      return data.rate?.kind === "rate" ? 7 + data.rate.rows.length : 5;
    case "recipes":
      return 4 + (data.recipes ? Math.min(data.recipes.madeFromCount + 1, 7) + Math.min(data.recipes.usedInOutputs, 5) : 0);
    case "market":
      return 4;
    case "line": {
      const line = data.fusionLine.line;
      return 4 + (line ? Math.ceil(line.from.length / 3) + Math.ceil(line.into.length / 3) : 2);
    }
    case "yours":
      return 7;
  }
};

/** Whether a section has something to show (an empty one is left out, so the columns balance on what is there). */
const present = (key: SheetKey, { data }: SectionProps): boolean => {
  switch (key) {
    case "overview":
      return data.overview !== null;
    case "rate":
      return true;
    case "recipes":
      return data.recipes !== null && data.recipes.madeFromCount + data.recipes.usedInCount > 0;
    case "market":
      return !(data.market.status === "ready" && data.market.summary === null);
    case "line":
      return data.fusionLine.status === "loading" || (data.fusionLine.status === "ready" && data.fusionLine.line !== null);
    case "yours":
      return data.yours !== null;
  }
};

const render = (key: SheetKey, props: SectionProps): ReactNode => {
  switch (key) {
    case "overview":
      return <OverviewSection key={key} {...props} />;
    case "rate":
      return props.data.profile === "ironman" ? <RateSection key={key} {...props} /> : <PriceSection key={key} {...props} />;
    case "recipes":
      return <RecipesSection key={key} {...props} />;
    case "market":
      return <MarketSection key={key} {...props} />;
    case "line":
      return <LineSection key={key} {...props} />;
    case "yours":
      return <YoursSection key={key} {...props} />;
  }
};

/**
 * Everything about the shard as sections in the profile's order (Ironman: Overview · Your rate · Yours | Recipes ·
 * Fusion line · Market; Normal: Overview · Price · Market · Recipes · Yours · Fusion line). Two balanced columns when the
 * body is wide (each column in reading order, so on a narrow body they simply stack into one), one on phones.
 */
export const SheetBody = ({
  className,
  headingLevel = 3,
  ...props
}: SectionProps & { className?: string; /** 2 on the shard page (under its h1). */ headingLevel?: 2 | 3 }) => {
  const keys = SECTION_ORDER[props.data.profile].filter((key) => present(key, props));
  const [left, right] = balance(keys, (key) => estimate(key, props));
  return (
    <SectionLevelContext.Provider value={headingLevel}>
      <div className={cn("@container/sheet min-w-0", className)}>
        <div className="grid min-w-0 items-start gap-x-8 gap-y-6 @2xl/sheet:grid-cols-2">
          <div className="min-w-0 space-y-6">{left.map((key) => render(key, props))}</div>
          {right.length > 0 && <div className="min-w-0 space-y-6">{right.map((key) => render(key, props))}</div>}
        </div>
      </div>
    </SectionLevelContext.Provider>
  );
};
