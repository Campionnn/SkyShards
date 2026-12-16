import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { ButtonLink, Fact, InfoHint, KitLabel, Segmented } from "../../components/ui";
import type { ProfileType } from "../../utilities";
import { Avatar } from "./ProfileChip";
import { formatCount, plural } from "./chipText";
import { kuudraLabel, levelsSet, timeAgo } from "./panelText";
import type { ProfileSummary } from "./profileSummary";

// What the header chip opens (connected-site S-YOU-02; approved mockup): the popover on desktop, the bottom sheet on
// phones. Five controls (critique round 1: each destination once): the profile switch, the Hypixel import line (S2 puts
// its "Import from Hypixel" card in `importCard`), the stats as one line of facts with "Edit in Calculator", one Manage
// Inventory row and one Shards row. Auto Save stays in the calculator.

const Section = ({ label, actions, children }: { label: string; actions?: ReactNode; children: ReactNode }) => (
  <section aria-label={label} className="border-t border-line px-3 pt-2.5 pb-3 first:border-t-0">
    <KitLabel className="mb-2 min-h-6" actions={actions}>
      {label}
    </KitLabel>
    {children}
  </section>
);

const ROW =
  "focus-ring-inset flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-left text-body text-fg-body transition-colors duration-(--duration-hover) hover:bg-surface-hover";

/** A row that goes somewhere: what you have (two lines), where it opens, a chevron. */
const RowBody = ({ main, sub, target }: { main: ReactNode; sub?: ReactNode; target: string }) => (
  <>
    <span className="min-w-0 flex-1">
      <span className="block truncate">{main}</span>
      {sub && <span className="block truncate text-meta text-fg-meta">{sub}</span>}
    </span>
    <span className="shrink-0 text-meta text-fg-meta">{target}</span>
    <ChevronRight aria-hidden className="size-3.5 shrink-0 text-fg-meta" />
  </>
);

const join = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" · ");

/** "Kuudra T5", or "No Kuudra" alone (the calculator's own option label). */
const KuudraFact = ({ tier }: { tier: string }) => (tier === "none" ? <Fact value={kuudraLabel(tier)} /> : <Fact label="Kuudra" value={kuudraLabel(tier)} />);

export interface ProfilePanelProps {
  summary: ProfileSummary;
  /** For "Imported 2 hr ago". */
  now: number;
  onProfile: (profile: ProfileType) => void;
  onManage: () => void;
  /** A link was followed: close the popover / sheet. */
  onNavigate: () => void;
  /** Session S2's "Import from Hypixel" card (username, preview, Apply), under the import line. */
  importCard?: ReactNode;
}

export const ProfilePanel = ({ summary, now, onProfile, onManage, onNavigate, importCard }: ProfilePanelProps) => {
  const ironman = summary.profileType === "ironman";
  const { stats, profileMeta } = summary;
  const levels = levelsSet(summary);
  const customPrices = summary.customPrices.buyOrder + summary.customPrices.instantBuy;
  const ironmanStats = (
    <>
      <Fact label="Hunting Fortune" value={formatCount(stats.hunterFortune)} />
      <Fact label="Safari" value={formatCount(stats.safariFortune)} />
    </>
  );
  return (
    <div className="text-body">
      <Section label="Profile">
        <Segmented<ProfileType>
          label="Profile"
          value={summary.profileType}
          onChange={onProfile}
          className="flex w-full pointer-coarse:h-11 [&>button]:flex-1"
          options={[
            { value: "ironman", label: "Ironman Profile", title: "No Bazaar: time per shard, from your rates and Hunting Fortune" },
            { value: "normal", label: "Normal Profile", title: "Bazaar: cost per shard in coins" },
          ]}
        />
      </Section>

      <Section label="Hypixel import">
        {profileMeta ? (
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar username={profileMeta.username} large />
            <div className="min-w-0 flex-1">
              <div className="truncate text-body font-semibold text-fg">
                {profileMeta.username} <span className="font-normal text-fg-muted">· {profileMeta.profileName}</span>
              </div>
              <div className="truncate text-meta text-fg-meta">Imported {timeAgo(profileMeta.lastImportTime, now)}</div>
            </div>
          </div>
        ) : (
          <p className="text-secondary text-fg-muted">Nothing imported yet</p>
        )}
        {importCard && <div className="mt-2">{importCard}</div>}
      </Section>

      <Section
        label="Stats"
        actions={
          <ButtonLink to="/" variant="ghost" onClick={onNavigate} className="-mr-1.5">
            Edit in Calculator
          </ButtonLink>
        }
      >
        {ironman ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {ironmanStats}
            <Fact label="Shard Levels" value={`${levels.set}/${levels.total}`} />
            <KuudraFact tier={stats.kuudraTier} />
          </div>
        ) : (
          <div className="space-y-1">
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              <Fact label="Prices" value={stats.instantBuyPrices ? "Instant Buy" : "Buy Order"} />
              <Fact label="Shard Levels" value={`${levels.set}/${levels.total}`} />
            </div>
            {/* The Ironman-only stats stay listed, off, with the reason behind the "?" (Greenhouse convention). */}
            <div className="flex items-center gap-1.5" data-ironman-only>
              <div aria-disabled className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 opacity-40">
                {ironmanStats}
                <KuudraFact tier={stats.kuudraTier} />
              </div>
              <InfoHint title="Ironman only" label="About the Ironman-only stats" width={280} guide="profile">
                Hunting Fortune, Safari Hunting Fortune, Kuudra and 8 of the 9 shard levels change how fast you hunt shards, which only the Ironman profile
                counts. The Normal profile buys shards on the Bazaar, so they don't change its numbers.
              </InfoHint>
            </div>
          </div>
        )}
      </Section>

      <Section label="Yours">
        <div className="-mx-2 -mb-1.5 flex flex-col">
          <button type="button" className={ROW} onClick={onManage}>
            <RowBody
              main={
                summary.shardsOwned > 0 ? (
                  <>
                    <b className="font-semibold tabular-nums text-fg">{plural(summary.shardsOwned, "shard")}</b>
                    <span className="text-fg-muted"> · {plural(summary.shardTypes, "type")}</span>
                  </>
                ) : (
                  <span className="text-fg-muted">No shards yet</span>
                )
              }
              sub={
                summary.shardsOwned + summary.attributes > 0
                  ? join([
                      plural(summary.attributes, "attribute"),
                      summary.attributesMaxed > 0 && `${formatCount(summary.attributesMaxed)} maxed`,
                      summary.excludedShards > 0 && `${formatCount(summary.excludedShards)} excluded`,
                    ])
                  : "Import from Hypixel or add them by hand"
              }
              target="Manage Inventory"
            />
          </button>
          <Link to="/shards" className={ROW} onClick={onNavigate}>
            <RowBody
              main={
                summary.customRates + customPrices > 0 ? (
                  <b className="font-semibold tabular-nums text-fg">
                    {join([summary.customRates > 0 && plural(summary.customRates, "custom rate"), customPrices > 0 && plural(customPrices, "custom price")])}
                  </b>
                ) : (
                  <span className="text-fg-muted">No custom rates or prices</span>
                )
              }
              sub="Ironman Rates · Bazaar Prices"
              target="Shards"
            />
          </Link>
        </div>
      </Section>
    </div>
  );
};
