import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { Check, Send } from "lucide-react";
import { Bone, cn, DialogFrame, InfoHint, KitButton, KitTooltip, ModalDialog, useToast } from "../../components/ui";
import { DiscordIcon } from "../../components/ui/BrandIcons";
import type { AcquisitionMethod } from "../../data/shardSourceTypes";
import { SHARD_SOURCES } from "../../data/shardSources";
// The files, not the barrels (the hooks barrel pulls the profile feature; importHost stays tiny).
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { useFusionData } from "../../hooks/useFusionData";
import type { RateShard } from "../../services/rateModel";
import type { FusionJson } from "../../types/types";
import { ApiError, startLogin } from "../auth/authService";
import { useAuth } from "../auth/useAuth";
import { openHypixelImport, useHypixelImportRequest } from "../import/importHost";
import { ProblemRow } from "../import/ImportParts";
import { timeAgo } from "../profile/panelText";
import { useYou } from "../profile/useYou";
import { rarityText } from "../shard/labelParts";
import { fmtRate } from "../shard/sheetFormat";
import { ensureMyReports, latestReport, myReportsSnapshot, subscribeMyReports, upsertMyReport } from "./myReports";
import { buildReportBody, sendReport, type Report } from "./ratesClient";
import { cancelPendingDelete, deletedReportFor, deleteWithUndo } from "./reportDelete";
import { clearReportDraft, loadReportDraft, saveReportDraft } from "./reportDraft";
import {
  allDefault,
  avatarUrl,
  draftOf,
  earlierState,
  EMPTY_FIELDS,
  fromDraft,
  measurementOf,
  multiplierOk,
  reportProblemOf,
  statsFromImport,
  statsParamsFromForm,
  userName,
  withEdits,
  type MeasureFields,
} from "./reportForm";
import { closeRateReport, type RateReportRequest } from "./reportHost";
import {
  baseOf,
  isFarFromToday,
  measurementProblem,
  perHourOf,
  reportFields,
  reportMethods,
  reportMultiplier,
  statsFromParams,
  todayBaseFor,
  type ReportStatKey,
  type ReportStats,
} from "./reportModel";
import { AccountSection, CountsSection, GotSection, MethodSection, StatsSection, type AccountView, type CountsView, type EarlierView } from "./ReportSections";
import { COUNTS, DIALOG, DONE, GOT, methodLabel, STATS, waitText, whenText } from "./reportText";

// "Report your rate for Ghost" (D16; approved mockup /mockup/rate-report, research/rate-reports/mockup/NOTES.md). ONE kit
// ModalDialog align="top" whose DialogFrame swaps from the form to the sent frame. Sections like Greenhouse's
// SubmitFlowDialog; numbers live from reportModel (the calculator's own rate model); stats prefilled from the calculator
// settings, edits stay in the dialog; logged out, "Log in to report" saves the draft (sessionStorage) and leaves for
// Discord, and the host reopens the dialog on return. Send problems sit in the footer above Send (in view on a phone);
// no toast while the sent frame shows. Focus moves on purpose after every action; Enter sends from "What you got".

/** Below this rate at your stats a short session is mostly noise: the slow-shard hint replaces the 10-minute one. */
const SLOW_RATE = 10;

type Focus = "first" | "firstStat" | "login" | "close" | null;
type FooterError = { text: string; limited: boolean };

/** Only a precise pointer gets a focused field on open (on a phone the keyboard would cover the dialog). */
const finePointer = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches;

const FOCUS_SELECTOR: Record<Exclude<Focus, null>, string> = {
  first: "[data-report-measure] input",
  firstStat: "[data-report-stats] input",
  login: "[data-report-login]",
  close: "[data-report-close]",
};

interface ShardInfo {
  id: string;
  name: string;
  rarity: RateShard["rarity"];
  rateShard: RateShard;
  /** rates.json's base (the calculator's). */
  defaultRate: number;
  methods: ReturnType<typeof reportMethods>;
}

const shardInfo = (fusion: FusionJson, rates: Readonly<Record<string, number>>, internalId: string): ShardInfo | null => {
  for (const [id, shard] of Object.entries(fusion.shards)) {
    if (shard.internal_id !== internalId) continue;
    const defaultRate = rates[id] ?? 0;
    return {
      id,
      name: shard.name,
      rarity: shard.rarity,
      rateShard: { id, internal_id: internalId, rarity: shard.rarity },
      defaultRate,
      methods: reportMethods(internalId, defaultRate),
    };
  }
  return null;
};

/** The app-wide dialog (the host renders it while a request is open). `authError`: a refused Discord login's code. */
export const RateReportDialog = ({ request, authError }: { request: RateReportRequest; authError: string | null }) => {
  const { fusionData, rates } = useFusionData();
  const info = useMemo(() => (fusionData && rates ? shardInfo(fusionData, rates, request.shard) : null), [fusionData, rates, request.shard]);
  const ready = fusionData !== null && rates !== null;
  // Unknown shard, or one that takes no reports: nothing to ask.
  useEffect(() => {
    if (ready && (!info || info.methods.length === 0)) closeRateReport();
  }, [ready, info]);
  if (!info || info.methods.length === 0) return ready ? null : <LoadingFrame />;
  return <ReportForm key={request.id} request={request} info={info} authError={authError} />;
};

const LoadingFrame = () => {
  const titleId = useId();
  return (
    <ModalDialog labelledBy={titleId} onClose={closeRateReport} maxWidth="max-w-xl" align="top">
      <DialogFrame id={titleId} title={DIALOG.hintTitle} onClose={closeRateReport}>
        <div role="status" aria-label={DIALOG.loading} className="animate-pulse space-y-3 motion-reduce:animate-none">
          <Bone className="h-3 w-24" />
          <Bone className="h-8 w-full rounded-control" />
          <Bone className="h-3 w-40" />
          <Bone className="h-8 w-3/4 rounded-control" />
        </div>
      </DialogFrame>
    </ModalDialog>
  );
};

const ReportForm = ({ request, info, authError }: { request: RateReportRequest; info: ShardInfo; authError: string | null }) => {
  const titleId = useId();
  const toasts = useToast();
  const { toast } = toasts;
  const { form } = useCalculatorState();
  const meta = useYou((you) => you.profileMeta);
  const auth = useAuth();
  const mine = useSyncExternalStore(subscribeMyReports, myReportsSnapshot, myReportsSnapshot);
  const source = SHARD_SOURCES[request.shard];

  // The draft (back from the Discord login), else a fresh form on the asked or the base method.
  const [restored] = useState(() => (request.fromDraft ? fromDraft(loadReportDraft(), request.shard, info.methods) : null));
  const [method, setMethod] = useState<AcquisitionMethod>(() => info.methods.find((m) => m === request.method) ?? restored?.method ?? info.methods[0]);
  const [rateMode, setRateMode] = useState(restored?.rateMode ?? false);
  const [fields, setFields] = useState<MeasureFields>(restored?.fields ?? EMPTY_FIELDS);
  const [edits, setEdits] = useState<ReportStats>(restored?.edits ?? {});
  const [tool, setTool] = useState<string | null>(restored?.tool ?? null);
  const [phase, setPhase] = useState<"form" | "sending" | "sent">("form");
  const [sent, setSent] = useState<{ report: Report; replaced: boolean } | null>(null);
  const [footerError, setFooterError] = useState<FooterError | null>(null);
  const [expired, setExpired] = useState(false);
  const [focus, setFocus] = useState<Focus>(null);
  const [now, setNow] = useState(() => Date.now());
  const closed = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const loggedIn = auth.user !== null;
  useEffect(() => {
    if (loggedIn) void ensureMyReports();
  }, [loggedIn]);

  // ─── The numbers ───
  const asked = useMemo(() => reportFields(info.rateShard, method), [info.rateShard, method]);
  const prefill = useMemo(() => statsFromParams(statsParamsFromForm(form), asked), [form, asked]);
  const stats = withEdits(prefill, edits);
  const edited = asked.some((field) => field in edits);
  const measurement = measurementOf(fields, rateMode);
  const problem = measurementProblem(measurement);
  const perHour = perHourOf(measurement);
  const m = reportMultiplier(info.rateShard, method, stats);
  const base = baseOf(perHour, m);
  const badStats = !multiplierOk(m);
  const today = todayBaseFor(request.shard, method, info.defaultRate);
  const atStats = info.defaultRate * m;
  const slowRate = atStats > 0 && atStats < SLOW_RATE ? atStats : null;

  // ─── Your earlier report for this method ───
  const earlierReport = loggedIn && mine.status === "ready" ? latestReport(mine.reports, request.shard, method) : null;
  const earlier = earlierReport ? earlierState(earlierReport, now / 1000) : null;
  // Deleting doesn't reset the 24 h cooldown (contract §3): a report deleted in its cooldown keeps the method locked.
  const deletedReport = loggedIn && !earlierReport ? deletedReportFor(request.shard, method) : null;
  const deletedLocked = deletedReport !== null && earlierState(deletedReport, now / 1000) === "cooldown";
  const locked = earlier === "cooldown" || deletedLocked;
  const cooldownOf = (report: Report) => GOT.cooldown(info.name, whenText(report.createdAt * 1000, now), waitText(report.nextReportAt - now / 1000));
  const loadingEarlier = loggedIn && (mine.status === "loading" || mine.status === "idle");
  const earlierView: EarlierView | null = earlierReport
    ? {
        line: GOT.yourReport(earlierReport.perHour, locked ? null : whenText(earlierReport.createdAt * 1000, now)),
        note: locked ? cooldownOf(earlierReport) : GOT.replaces,
      }
    : deletedReport && deletedLocked
      ? { line: null, note: cooldownOf(deletedReport) }
      : null;

  // ─── Account ───
  const refused = authError === "account_too_new" ? "too-new" : authError === "banned" || auth.banned ? "banned" : null;
  const account: AccountView =
    refused && !loggedIn
      ? { kind: "out", note: refused }
      : auth.banned
        ? { kind: "out", note: "banned" }
        : auth.loading
          ? { kind: "checking" }
          : auth.user
            ? { kind: "in", name: userName(auth.user), avatar: avatarUrl(auth.user.id, auth.user.avatar) }
            : { kind: "out", note: expired ? "expired" : null };
  const blocked = account.kind === "out" && (account.note === "too-new" || account.note === "banned");

  const canSend = account.kind === "in" && phase === "form" && problem === null && !badStats && !locked && !loadingEarlier && !footerError?.limited;

  // ─── Focus on purpose (the control that had it is gone, or the next step is elsewhere) ───
  useEffect(() => {
    if (!focus) return;
    const scope = [...document.querySelectorAll<HTMLElement>("dialog[open]")].at(-1);
    scope?.querySelector<HTMLElement>(FOCUS_SELECTOR[focus])?.focus();
    setFocus(null);
  }, [focus]);
  // The login answered after the dialog opened: take the first field if nothing else has focus yet.
  const accountKind = account.kind;
  const previousKind = useRef(accountKind);
  useEffect(() => {
    const was = previousKind.current;
    previousKind.current = accountKind;
    if (was === "checking" && accountKind === "in" && document.activeElement?.tagName === "DIALOG" && finePointer()) setFocus("first");
  }, [accountKind]);

  // "Import from Hypixel" opens the import dialog over this one; when it closes, focus goes to the first stat (its button may
  // be gone: the stats aren't the defaults any more).
  const importRequest = useHypixelImportRequest();
  const [importing, setImporting] = useState(false);
  useEffect(() => {
    if (!importing || importRequest !== null) return;
    setImporting(false);
    setFocus("firstStat");
  }, [importing, importRequest]);

  const close = () => {
    closed.current = true;
    closeRateReport();
  };

  const login = () => {
    // The draft survives the full-page redirect; the host reopens the dialog on the way back (reportDraft.ts).
    const returnPath = `${window.location.pathname}${window.location.search}`;
    saveReportDraft(draftOf({ shard: request.shard, method, rateMode, fields, edits, tool, returnPath, reopen: true }));
    startLogin(returnPath);
  };

  const send = async () => {
    if (!canSend) return;
    setFooterError(null);
    setPhase("sending");
    // A pending Delete of this shard × method (its Undo time) would remove the report this one replaces in place.
    cancelPendingDelete(request.shard, method, toasts.dismiss);
    try {
      const result = await sendReport(
        // build: the data version (fusion-data + rates.json) the client's multiplier came from, for the review.
        buildReportBody({ shard: info.rateShard, method, measurement, stats, tool, multiplier: m, build: __SHARE_DATA_VERSION__ }),
      );
      upsertMyReport(result.report);
      clearReportDraft();
      if (closed.current) {
        // Closed before the answer: the toast is the confirmation (never over the sent frame).
        toast({
          id: "rate-report-sent",
          title: result.replaced ? DONE.updated : DONE.sent,
          description: DONE.toastBody(info.name, result.report.perHour, methodLabel(method, source)),
          variant: "success",
        });
        return;
      }
      setSent(result);
      setPhase("sent");
      setFocus("close");
    } catch (error) {
      const found = reportProblemOf(error, info.name, earlierReport ? whenText(earlierReport.createdAt * 1000, Date.now()) : null);
      if (closed.current) {
        toast({
          id: "rate-report-sent",
          title: DONE.notSent,
          description: found.kind === "footer" || found.kind === "cooldown" ? found.text : undefined,
          variant: "error",
        });
        return;
      }
      setPhase("form");
      if (found.kind === "expired") {
        setExpired(true);
        setFocus("login");
      } else if (found.kind === "footer") setFooterError({ text: found.text, limited: found.limited });
      else if (found.kind === "cooldown") {
        setFooterError({ text: found.text, limited: true });
        void ensureMyReports();
      }
      // banned: the auth store marked it (apiFetch); the account section says so.
      if (error instanceof ApiError && error.status === 429 && error.retryAfter !== null) {
        const wait = error.retryAfter * 1000;
        window.setTimeout(() => setFooterError((current) => (current?.limited ? null : current)), wait);
      }
    }
  };

  const onEnter = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    void send();
  };

  const counts: CountsView = badStats
    ? { kind: "bad", text: COUNTS.badStats(m) }
    : problem !== null || !Number.isFinite(base)
      ? { kind: "enter" }
      : {
          kind: "ready",
          parts: method === info.methods[0] ? COUNTS.base(base, perHour, m) : COUNTS.methodBase(methodLabel(method, source), base, perHour, m),
          compare:
            method === info.methods[0] ? COUNTS.today(info.defaultRate, atStats) : COUNTS.todayOther(info.defaultRate, methodLabel(info.methods[0], source)),
          far: isFarFromToday(base, today) && today ? COUNTS.far(base / today) : null,
        };

  const provenance =
    statsFromImport(meta, form, asked) && meta ? `${STATS.fromCalculator} · ${STATS.imported(timeAgo(meta.lastImportTime, now))}` : STATS.fromCalculator;

  const sendReason = locked
    ? (earlierView?.note ?? null)
    : loadingEarlier
      ? GOT.checkingMine
      : badStats
        ? DIALOG.checkStats
        : problem !== null
          ? DIALOG.enterFirst
          : null;
  const sendButton = (
    <KitButton
      variant="primary"
      size="md"
      loading={phase === "sending"}
      disabled={account.kind !== "in" || (!canSend && phase === "form" && !footerError?.limited)}
      aria-disabled={footerError?.limited || undefined}
      onClick={() => void send()}
      className={cn("pointer-coarse:h-11", footerError?.limited && "cursor-not-allowed opacity-40")}
    >
      <Send aria-hidden /> {phase === "sending" ? DIALOG.sending : DIALOG.send}
    </KitButton>
  );

  const footer =
    phase === "sent" ? (
      <KitButton data-report-close variant="neutral" size="md" onClick={close} className="pointer-coarse:h-11">
        {DIALOG.close}
      </KitButton>
    ) : blocked ? (
      <KitButton variant="neutral" size="md" onClick={close} className="pointer-coarse:h-11">
        {DIALOG.close}
      </KitButton>
    ) : account.kind === "out" ? (
      <>
        <span className="mr-auto w-full text-meta text-fg-meta sm:w-auto">{DIALOG.keptNote}</span>
        <KitButton variant="ghost" size="md" onClick={close} className="pointer-coarse:h-11">
          {DIALOG.cancel}
        </KitButton>
        <KitButton data-report-login data-autofocus={finePointer() || undefined} variant="discord" size="md" onClick={login} className="pointer-coarse:h-11">
          <DiscordIcon aria-hidden className="pointer-events-none" /> {DIALOG.login}
        </KitButton>
      </>
    ) : (
      <>
        {/* Send problems sit right above the buttons: in view on a phone without scrolling. */}
        {footerError && (
          <div className="w-full">
            <ProblemRow>{footerError.text}</ProblemRow>
          </div>
        )}
        <KitButton variant="ghost" size="md" onClick={close} className="pointer-coarse:h-11">
          {DIALOG.cancel}
        </KitButton>
        {sendReason && account.kind === "in" && phase === "form" ? (
          <KitTooltip label={DIALOG.send} hint={sendReason}>
            {sendButton}
          </KitTooltip>
        ) : (
          sendButton
        )}
      </>
    );

  const title =
    phase === "sent" && sent ? (
      sent.replaced ? (
        DONE.updated
      ) : (
        DONE.sent
      )
    ) : (
      <>
        {DIALOG.title} <span className={rarityText(info.rarity)}>{info.name}</span>
      </>
    );

  return (
    <ModalDialog labelledBy={titleId} onClose={close} maxWidth="max-w-xl" align="top">
      <DialogFrame
        id={titleId}
        title={title}
        hint={
          phase === "sent" ? undefined : (
            <InfoHint title={DIALOG.hintTitle} label={DIALOG.hintLabel} width={320}>
              {DIALOG.hint}
            </InfoHint>
          )
        }
        onClose={close}
        footer={footer}
      >
        {phase === "sent" && sent ? (
          <>
            <p className="flex items-start gap-2 text-body text-fg-body">
              <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-gain" />
              {DONE.thanks}
            </p>
            <p className="text-secondary text-fg-muted">
              <span className={cn("font-medium", rarityText(info.rarity))}>{info.name}</span> · {methodLabel(sent.report.method, source)} ·{" "}
              <b className="font-semibold tabular-nums text-fg">{fmtRate(sent.report.perHour)}/hr</b> · {DONE.countsAs}{" "}
              <span className="tabular-nums text-fg-body">{fmtRate(sent.report.base ?? baseOf(sent.report.perHour, m))}/hr</span>
            </p>
            <p className="text-secondary text-pretty text-fg-muted">{DONE.latest(info.name)}</p>
          </>
        ) : (
          <>
            <AccountSection
              view={account}
              onLogout={() => {
                auth.logout();
                setFooterError(null);
                setFocus("login");
              }}
            />
            {!blocked && (
              <>
                <MethodSection
                  methods={info.methods}
                  method={method}
                  source={source}
                  onChange={(next) => {
                    setMethod(next);
                    setTool(null);
                    setFooterError(null);
                  }}
                />
                <GotSection
                  rateMode={rateMode}
                  onMode={setRateMode}
                  fields={fields}
                  onFields={(patch) => setFields((current) => ({ ...current, ...patch }))}
                  problem={problem}
                  perHour={perHour}
                  slowRate={slowRate}
                  earlier={earlierView}
                  loadingEarlier={loadingEarlier}
                  onDelete={() => {
                    if (!earlierReport) return;
                    deleteWithUndo(earlierReport, info.name, toasts);
                    setFocus("first");
                  }}
                  locked={locked}
                  onEnter={onEnter}
                  autoFocusFirst={account.kind === "in" && !locked && !loadingEarlier && finePointer()}
                />
                {!locked && <CountsSection view={counts} />}
                <StatsSection
                  fields={asked}
                  stats={stats}
                  onStat={(key: ReportStatKey, value: number) => setEdits((current) => ({ ...current, [key]: value }))}
                  onBait={(used) => setEdits((current) => ({ ...current, woodenBait: used }))}
                  edited={edited}
                  provenance={provenance}
                  defaults={!edited && allDefault(prefill)}
                  onImport={() => {
                    setImporting(true);
                    openHypixelImport();
                  }}
                  onReset={() => {
                    setEdits((current) => {
                      const next = { ...current };
                      for (const field of asked) delete next[field];
                      return next;
                    });
                    setFocus("firstStat");
                  }}
                  method={method}
                  tool={tool}
                  onTool={setTool}
                  badStats={badStats}
                  locked={locked}
                />
              </>
            )}
          </>
        )}
      </DialogFrame>
    </ModalDialog>
  );
};
