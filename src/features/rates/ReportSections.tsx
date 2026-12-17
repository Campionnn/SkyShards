import { useId, type KeyboardEvent, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, Download, LogOut } from "lucide-react";
import { Bone, cn, Dropdown, InfoHint, KitButton, LinkButton, MenuItem, NumberField, Segmented, Spinner, Switch } from "../../components/ui";
import { LEVELED_SHARDS } from "../../constants/calculator";
import type { AcquisitionMethod, ShardSource } from "../../data/shardSourceTypes";
import { ProblemRow } from "../import/ImportParts";
import { ShardLabel } from "../shard/ShardLabel";
import { fmtRate } from "../shard/sheetFormat";
import { problemField, problemShown, TOOL_KIND, TOOL_TIERS, type MeasureFields } from "./reportForm";
import { STAT_BOUNDS, type ReportField, type ReportStatKey, type ReportStats } from "./reportModel";
import { ACCOUNT, COUNTS, DIALOG, GOT, methodLabel, slowLength, STATS } from "./reportText";

// "Report your rate" (D16): the dialog's sections, as the owner approved them (/mockup/rate-report round 2). Greenhouse
// SubmitFlowDialog's order and look (a small uppercase heading per section, Account first) on the SkyShards kit:
// Account · Method · What you got · What it counts as (the live result right under the numbers) · Your stats for this
// method (+ Tool (optional)). The login box is text only: the footer's "Log in to report" is the view's one Discord button.

/** A section: small uppercase heading (h3 under the dialog's h2), its "?" after it, meta on the right. Not a landmark. */
const Section = ({
  title,
  hint,
  meta,
  children,
}: {
  title: string;
  hint?: { title: string; label: string; text: string };
  meta?: ReactNode;
  children: ReactNode;
}) => {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="min-w-0 space-y-2">
      <div className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="flex items-center gap-1">
          <h3 id={id} className="text-label uppercase text-fg-meta">
            {title}
          </h3>
          {hint && (
            <InfoHint title={hint.title} label={hint.label} width={300}>
              {hint.text}
            </InfoHint>
          )}
        </span>
        {meta && <span className="ml-auto min-w-0 text-meta text-fg-meta">{meta}</span>}
      </div>
      {children}
    </div>
  );
};

// ─── Account ──────────────────────────────────────────────────────────────────────────────────────

export type AccountView =
  | { kind: "checking" }
  | { kind: "in"; name: string; avatar: string }
  /** `note`: why the player is out (expired) or can't report at all (too new, banned). */
  | { kind: "out"; note: "expired" | "too-new" | "banned" | null };

export const AccountSection = ({ view, onLogout }: { view: AccountView; onLogout: () => void }) => (
  <Section title={DIALOG.account}>
    {view.kind === "checking" ? (
      <p role="status" className="flex min-h-8 items-center gap-2 text-secondary text-fg-muted">
        <Spinner className="size-3.5 text-go-fg" /> {ACCOUNT.checking}
      </p>
    ) : view.kind === "in" ? (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <img src={view.avatar} alt="" width={24} height={24} className="size-6 shrink-0 rounded-full bg-surface-hover" />
        <span className="min-w-0 text-body break-words text-fg-body">
          {ACCOUNT.loggedInAs} <b className="font-semibold text-fg">{view.name}</b>
        </span>
        <KitButton variant="ghost" size="sm" onClick={onLogout} className="ml-auto pointer-coarse:h-11">
          <LogOut aria-hidden /> {ACCOUNT.logout}
        </KitButton>
      </div>
    ) : view.note ? (
      // One problem look for every account answer (Import's row); expired logs in again from the footer.
      <ProblemRow>{view.note === "too-new" ? ACCOUNT.tooNew : view.note === "banned" ? ACCOUNT.banned : ACCOUNT.expired}</ProblemRow>
    ) : (
      <div className="min-w-0 space-y-1 rounded-control border border-line bg-surface-well px-3 py-2.5">
        <p className="text-body font-medium text-fg">{ACCOUNT.needLogin}</p>
        <p className="text-meta text-pretty text-fg-meta">{ACCOUNT.privacy}</p>
      </div>
    )}
  </Section>
);

// ─── Method ───────────────────────────────────────────────────────────────────────────────────────

export const MethodSection = ({
  methods,
  method,
  source,
  onChange,
}: {
  methods: readonly AcquisitionMethod[];
  method: AcquisitionMethod;
  source: ShardSource | undefined;
  onChange: (method: AcquisitionMethod) => void;
}) => (
  <Section title={DIALOG.method}>
    {methods.length > 1 ? (
      // max-w-full: on a phone a long name wraps inside its segment instead of overflowing.
      <Segmented
        label={DIALOG.method}
        value={method}
        onChange={onChange}
        className="max-w-full"
        options={methods.map((m) => ({ value: m, label: <span className="block leading-tight">{methodLabel(m, source)}</span> }))}
      />
    ) : (
      <p className="text-body text-fg-body">{methodLabel(method, source)}</p>
    )}
  </Section>
);

// ─── What you got ─────────────────────────────────────────────────────────────────────────────────

export interface EarlierView {
  /** "Your report: 900/hr on 12 Dec"; null after you deleted it in its cooldown (only the cooldown sentence stays). */
  line: string | null;
  /** "A new report replaces it." or the cooldown sentence. */
  note: string;
}

export const GotSection = ({
  rateMode,
  onMode,
  fields,
  onFields,
  problem,
  perHour,
  slowRate,
  earlier,
  loadingEarlier,
  onDelete,
  locked,
  onEnter,
  autoFocusFirst,
}: {
  rateMode: boolean;
  onMode: (rate: boolean) => void;
  fields: MeasureFields;
  onFields: (patch: Partial<MeasureFields>) => void;
  /** reportModel's measurementProblem (shown once its field was touched). */
  problem: string | null;
  /** The measurement per hour (NaN when not a number). */
  perHour: number;
  /** The rate at your stats when the shard is slow (< 10/hr): replaces the 10-minute hint. */
  slowRate: number | null;
  earlier: EarlierView | null;
  /** GET /mine still loading: a bone where the earlier report would be. */
  loadingEarlier: boolean;
  onDelete: () => void;
  /** The shard × method cooldown: this method's fields can't be sent. */
  locked: boolean;
  /** Enter in one of these fields sends (only here: the reviewers' rule). */
  onEnter: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** Mark the first field for the dialog's first focus (a precise pointer, logged in). */
  autoFocusFirst: boolean;
}) => {
  const hintId = useId();
  const field = problemField(problem, rateMode);
  const shown = problemShown(problem, rateMode, fields) ? problem : null;
  const valid = problem === null && Number.isFinite(perHour) && perHour > 0;
  // A ref runs before ModalDialog's open effect, which focuses [data-autofocus].
  const firstRef = (el: HTMLInputElement | null) => {
    if (el && autoFocusFirst) el.setAttribute("data-autofocus", "");
  };
  return (
    <Section
      title={DIALOG.got}
      meta={
        <Segmented
          label={GOT.modeLabel}
          value={rateMode ? "rate" : "session"}
          onChange={(v) => onMode(v === "rate")}
          disabled={locked}
          options={[
            { value: "session", label: GOT.session },
            { value: "rate", label: GOT.perHour },
          ]}
        />
      }
    >
      {loadingEarlier && (
        <span role="status" aria-label={GOT.checkingMine} className="block animate-pulse py-0.5 motion-reduce:animate-none">
          <Bone className="h-3.5 w-64 max-w-full" />
        </span>
      )}
      {earlier && (
        <div data-earlier-report className="min-w-0 space-y-0.5">
          {earlier.line && (
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-secondary text-fg-body">
              <span className="tabular-nums">{earlier.line}</span>
              <span aria-hidden className="text-fg-meta">
                ·
              </span>
              <LinkButton onClick={onDelete} className="pointer-coarse:min-h-11">
                {GOT.delete}
              </LinkButton>
            </p>
          )}
          <p className="text-secondary text-fg-muted">{earlier.note}</p>
        </div>
      )}
      <fieldset disabled={locked} className="min-w-0 space-y-2 disabled:opacity-40">
        <legend className="sr-only">{DIALOG.got}</legend>
        <div data-report-measure className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2" onKeyDown={onEnter}>
          {rateMode ? (
            <NumberField
              label={GOT.rateLabel}
              value={fields.perHour}
              onChange={(v) => onFields({ perHour: v })}
              min={0}
              unit={GOT.perHourUnit}
              width="w-36"
              aria-describedby={hintId}
              invalid={shown !== null}
              inputRef={firstRef}
            />
          ) : (
            <>
              <NumberField
                label={GOT.shardsLabel}
                value={fields.shards}
                onChange={(v) => onFields({ shards: v })}
                integer
                min={0}
                width="w-20"
                aria-describedby={hintId}
                invalid={field === "shards" && shown !== null}
                inputRef={firstRef}
              />
              <span className="text-body text-fg-body">{GOT.shardsIn}</span>
              <span className="inline-flex items-center gap-2">
                <NumberField
                  label={GOT.hoursLabel}
                  value={fields.hours}
                  onChange={(v) => onFields({ hours: v })}
                  integer
                  min={0}
                  max={24}
                  unit="h"
                  width="w-16"
                  aria-describedby={hintId}
                  invalid={field === "time" && shown !== null}
                />
                <NumberField
                  label={GOT.minutesLabel}
                  value={fields.minutes}
                  onChange={(v) => onFields({ minutes: v })}
                  integer
                  min={0}
                  max={59}
                  unit="min"
                  width="w-20"
                  aria-describedby={hintId}
                  invalid={field === "time" && shown !== null}
                />
              </span>
              {/* The session's rate ("–" while it isn't valid). Not live: "What it counts as" announces the result. */}
              <span className="text-body font-semibold whitespace-nowrap tabular-nums text-fg">
                = {valid ? fmtRate(perHour) : "–"}
                <span className="font-normal text-fg-meta">/hr</span>
              </span>
            </>
          )}
        </div>
        <p id={hintId} className={cn("text-meta text-pretty", shown ? "text-problem" : slowRate !== null && !rateMode ? "text-fg-muted" : "text-fg-meta")}>
          {shown ?? (rateMode ? GOT.rateHint : slowRate !== null ? GOT.slow(slowRate, slowLength(slowRate)) : GOT.hint)}
        </p>
      </fieldset>
    </Section>
  );
};

// ─── What it counts as ────────────────────────────────────────────────────────────────────────────

export type CountsView =
  | { kind: "enter" }
  | { kind: "bad"; text: string }
  /** [before, base (bold), after], the calculator's comparison, and the far note when there is one. */
  | { kind: "ready"; parts: readonly [string, string, string]; compare: string; far: string | null };

export const CountsSection = ({ view }: { view: CountsView }) => (
  <Section title={DIALOG.counts} hint={{ title: COUNTS.hintTitle, label: COUNTS.hintLabel, text: COUNTS.hint }}>
    {/* Always mounted, so the first sentence is announced too. */}
    <p role="status" className={cn("text-body text-pretty", view.kind === "bad" ? "text-problem" : view.kind === "ready" ? "text-fg-body" : "text-fg-muted")}>
      {view.kind === "enter" ? (
        COUNTS.enter
      ) : view.kind === "bad" ? (
        view.text
      ) : (
        <>
          {view.parts[0]}
          <b className="font-semibold tabular-nums text-fg">{view.parts[1]}</b>
          <span className="tabular-nums">{view.parts[2]}</span> <span className="text-fg-muted">{view.compare}</span>
        </>
      )}
    </p>
    {view.kind === "ready" && view.far && (
      <p className="flex items-start gap-1.5 text-secondary text-warn">
        <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {view.far}
      </p>
    )}
  </Section>
);

// ─── Your stats for this method ───────────────────────────────────────────────────────────────────

const LEVEL_SHARD = new Map<string, (typeof LEVELED_SHARDS)[number]>(LEVELED_SHARDS.map((l) => [l.key, l]));

const StatRow = ({
  field,
  value,
  onStat,
  invalid,
}: {
  field: ReportStatKey;
  value: number | null;
  onStat: (key: ReportStatKey, value: number) => void;
  invalid: boolean;
}) => {
  const id = useId();
  const level = LEVEL_SHARD.get(field);
  const bounds = STAT_BOUNDS[field];
  const label = field === "hunterFortune" ? STATS.hunterFortune : field === "safariFortune" ? STATS.safariFortune : STATS.level(level?.label ?? field);
  return (
    // Fortune takes its row; the levels two per row (a plain grid: a container query here collapsed in Chrome).
    <div className={cn("flex min-h-8 min-w-0 items-center justify-between gap-2", !level && "col-span-2")}>
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        {level ? (
          <ShardLabel shard={{ id: level.shardId, name: level.label, rarity: level.rarity }} size="s" interactive={false} truncate />
        ) : (
          <span className="text-body text-fg-body">{label}</span>
        )}
      </label>
      {/* One width for every stat, so the fields line up in their column. */}
      <NumberField
        id={id}
        label={label}
        value={value}
        onChange={(v) => onStat(field, v ?? 0)}
        integer={!!level}
        min={bounds.min}
        max={bounds.max}
        width="w-14"
        invalid={invalid}
      />
    </div>
  );
};

export const StatsSection = ({
  fields,
  stats,
  onStat,
  onBait,
  edited,
  provenance,
  defaults,
  onImport,
  onReset,
  method,
  tool,
  onTool,
  badStats,
  locked,
}: {
  fields: readonly ReportField[];
  stats: ReportStats;
  onStat: (key: ReportStatKey, value: number) => void;
  onBait: (used: boolean) => void;
  edited: boolean;
  /** "from your calculator settings · imported 2 hr ago" */
  provenance: string;
  /** Still the calculator's defaults: the warning + Import from Hypixel. */
  defaults: boolean;
  onImport: () => void;
  onReset: () => void;
  method: AcquisitionMethod;
  tool: string | null;
  onTool: (tool: string | null) => void;
  badStats: boolean;
  locked: boolean;
}) => {
  const tiers = TOOL_TIERS[method];
  const numeric = fields.filter((f): f is ReportStatKey => f !== "woodenBait");
  return (
    <Section
      title={DIALOG.stats}
      hint={{ title: STATS.hintTitle, label: STATS.hintLabel, text: STATS.hint }}
      meta={
        edited ? (
          <span className="inline-flex flex-wrap items-baseline justify-end gap-x-1.5">
            {STATS.edited} ·
            <LinkButton onClick={onReset} className="text-meta text-fg-muted pointer-coarse:min-h-11">
              {STATS.reset}
            </LinkButton>
          </span>
        ) : (
          provenance
        )
      }
    >
      <fieldset disabled={locked} className="min-w-0 space-y-2 disabled:opacity-40">
        <legend className="sr-only">{DIALOG.stats}</legend>
        {defaults && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-control border border-warn/25 bg-warn/5 px-3 py-2">
            <p className="flex min-w-48 flex-1 items-start gap-1.5 text-secondary text-pretty text-warn">
              <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              {STATS.defaults}
            </p>
            <KitButton size="sm" onClick={onImport} className="pointer-coarse:h-11">
              <Download aria-hidden /> {STATS.importAction}
            </KitButton>
          </div>
        )}
        <div data-report-stats className="grid min-w-0 grid-cols-2 gap-x-5 gap-y-1">
          {numeric.map((field) => (
            <StatRow
              key={field}
              field={field}
              value={stats[field] ?? null}
              onStat={onStat}
              invalid={badStats && (field === "hunterFortune" || field === "safariFortune")}
            />
          ))}
        </div>
        {fields.includes("woodenBait") && (
          <div className="space-y-0.5">
            <Switch checked={stats.woodenBait !== false} onChange={onBait} label={STATS.woodenBait} showLabel className="min-h-8 pointer-coarse:min-h-11" />
            {stats.woodenBait === false && <p className="text-meta text-pretty text-fg-meta">{STATS.noBait}</p>}
          </div>
        )}
        {tiers && (
          <details className="group">
            <summary className="hit-area focus-ring -mx-1 inline-flex cursor-pointer list-none items-center gap-1.5 rounded-inner px-1 py-0.5 text-secondary font-medium text-fg-body hover:text-fg pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
              <ChevronDown
                aria-hidden
                className="size-3.5 -rotate-90 text-fg-meta transition-transform duration-(--duration-ink) ease-snappy group-open:rotate-0"
              />
              {STATS.tool}
              {tool && <span className="font-normal text-fg-meta">{tool}</span>}
            </summary>
            <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <Dropdown
                label={STATS.toolLabel(TOOL_KIND[method] ?? "tool")}
                look="field"
                width={260}
                className="h-8 w-64 max-w-full justify-between pl-2.5 font-normal pointer-coarse:h-11"
                button={<span className={cn("truncate", !tool && "text-fg-meta")}>{tool ?? STATS.toolNone}</span>}
              >
                {(close) => (
                  <>
                    <MenuItem
                      checked={tool === null}
                      onSelect={() => {
                        close();
                        onTool(null);
                      }}
                    >
                      {STATS.toolNone}
                    </MenuItem>
                    {tiers.map((name) => (
                      <MenuItem
                        key={name}
                        checked={tool === name}
                        onSelect={() => {
                          close();
                          onTool(name);
                        }}
                      >
                        {name}
                      </MenuItem>
                    ))}
                  </>
                )}
              </Dropdown>
              <span className="min-w-0 text-meta text-fg-meta">{STATS.toolMeta}</span>
            </div>
          </details>
        )}
      </fieldset>
    </Section>
  );
};
