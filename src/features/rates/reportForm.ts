import type { AcquisitionMethod } from "../../data/shardSourceTypes";
import { DEFAULT_CALCULATION_PARAMS } from "../../constants/calculator";
import type { CalculationFormData } from "../../schemas";
import type { CalculationParams } from "../../types/types";
import type { HypixelProfileMeta } from "../../utilities/localStorage";
import { ApiError } from "../auth/authService";
import type { Report } from "./ratesClient";
import type { ReportDraft } from "./reportDraft";
import { REPORT_LIMITS, type Measurement, type ReportField, type ReportStatKey, type ReportStats } from "./reportModel";
import { ERRORS, GOT, waitText } from "./reportText";

// The report dialog's pure logic (D16, the approved mockup): the calculator's stats as params, the measurement as typed,
// your earlier report's state (replace / cooldown), API errors → what the dialog shows, the draft kept across the
// Discord login, the optional tool's names. No React; tested in reportForm.test.ts.

/** The calculator form's stats as params for `statsFromParams` (the dialog's prefill; no Bazaar or custom rates needed). */
export const statsParamsFromForm = (form: CalculationFormData): CalculationParams => ({
  ...DEFAULT_CALCULATION_PARAMS,
  hunterFortune: form.hunterFortune,
  safariFortune: form.safariFortune ?? 0,
  newtLevel: form.newtLevel,
  salamanderLevel: form.salamanderLevel,
  lizardKingLevel: form.lizardKingLevel,
  leviathanLevel: form.leviathanLevel,
  pythonLevel: form.pythonLevel,
  kingCobraLevel: form.kingCobraLevel,
  seaSerpentLevel: form.seaSerpentLevel,
  tiamatLevel: form.tiamatLevel,
  crocodileLevel: form.crocodileLevel,
  noWoodenBait: form.noWoodenBait,
});

/**
 * Whether the prefilled stats came from the last Hypixel import (the meta line "· imported 2 hr ago"): every asked
 * numeric field the import wrote still holds the imported value, and the import wrote at least one of them.
 */
export const statsFromImport = (meta: HypixelProfileMeta | null, form: CalculationFormData, fields: readonly ReportField[]): boolean => {
  const imported = meta?.fields as Partial<Record<string, unknown>> | undefined;
  if (!meta || !imported) return false;
  let any = false;
  for (const field of fields) {
    if (field === "woodenBait" || !(field in imported)) continue;
    if (imported[field] !== form[field]) return false;
    any = true;
  }
  return any;
};

/** Every numeric stat at 0: the calculator's defaults, never set (the warning + Import from Hypixel). */
export const allDefault = (stats: ReportStats): boolean => {
  const numbers = Object.entries(stats).filter(([key]) => key !== "woodenBait");
  return numbers.length > 0 && numbers.every(([, value]) => value === 0);
};

/** The fields as typed (null = empty). */
export interface MeasureFields {
  shards: number | null;
  hours: number | null;
  minutes: number | null;
  perHour: number | null;
}

export const EMPTY_FIELDS: MeasureFields = { shards: null, hours: null, minutes: null, perHour: null };

export const measurementOf = (fields: MeasureFields, rateMode: boolean): Measurement => {
  if (rateMode) return { kind: "rate", perHour: fields.perHour ?? NaN };
  const minutes = fields.hours === null && fields.minutes === null ? NaN : (fields.hours ?? 0) * 60 + (fields.minutes ?? 0);
  return { kind: "session", shards: fields.shards ?? NaN, minutes };
};

/** Which field a reportModel problem belongs to (that field is marked, and the problem shows once it was touched). */
export const problemField = (problem: string | null, rateMode: boolean): "shards" | "time" | "rate" | null =>
  !problem ? null : rateMode ? "rate" : /^Report a session/.test(problem) ? "time" : "shards";

/** Whether the problem should show yet: never red before the player touched the field it is about. */
export const problemShown = (problem: string | null, rateMode: boolean, fields: MeasureFields): boolean => {
  const field = problemField(problem, rateMode);
  const timeTouched = fields.hours !== null || fields.minutes !== null;
  if (field === "time") return timeTouched;
  if (field === "shards") return fields.shards !== null || timeTouched;
  if (field === "rate") return fields.perHour !== null;
  return false;
};

/** The multiplier is within what the API takes (0.04–8). */
export const multiplierOk = (m: number): boolean => m >= REPORT_LIMITS.minMultiplier && m <= REPORT_LIMITS.maxMultiplier;

/**
 * Your earlier report for this shard × method, as the dialog treats it: within 15 min a new one replaces it ("Report
 * updated"); 15 min – 24 h the cooldown (that method can't be sent); after 24 h a new one is added and counts instead.
 */
export type EarlierState = "replace" | "cooldown" | "add";

export const earlierState = (report: Pick<Report, "changeableUntil" | "nextReportAt">, nowS: number): EarlierState =>
  nowS < report.changeableUntil ? "replace" : nowS < report.nextReportAt ? "cooldown" : "add";

/** What a failed call means for the dialog. */
export type ReportProblem =
  /** 401: the login is gone (apiFetch dropped the token): log in again from the footer. */
  | { kind: "expired" }
  /** 403: banned. */
  | { kind: "banned" }
  /** 429 shard_cooldown (when /mine didn't know yet). */
  | { kind: "cooldown"; text: string }
  /** Shown in the footer above Send; `limited` = Send waits (429). */
  | { kind: "footer"; text: string; limited: boolean };

/** An ApiError (or anything thrown) → the dialog's problem, in the approved words. */
export const reportProblemOf = (error: unknown, shardName: string, earlierAt: string | null): ReportProblem => {
  if (!(error instanceof ApiError)) return { kind: "footer", text: ERRORS.network, limited: false };
  const wait = error.retryAfter !== null ? waitText(error.retryAfter) : null;
  if (error.status === 401) return { kind: "expired" };
  if (error.status === 403) return { kind: "banned" };
  if (error.status === 0) return { kind: "footer", text: ERRORS.network, limited: false };
  if (error.status === 429) {
    if (error.code === "shard_cooldown") return { kind: "cooldown", text: GOT.cooldown(shardName, earlierAt ?? "recently", wait ?? "a while") };
    if (error.code === "daily_limit") return { kind: "footer", text: ERRORS.daily(wait ?? "a few hours"), limited: true };
    return { kind: "footer", text: ERRORS.ip(wait ?? "a few minutes"), limited: true };
  }
  if (error.status === 422 || error.status === 400 || error.status === 413)
    return { kind: "footer", text: ERRORS.rejected(error.errors[0] ?? error.message), limited: false };
  if (error.status >= 500) return { kind: "footer", text: ERRORS.unavailable, limited: false };
  return { kind: "footer", text: ERRORS.rejected(error.message), limited: false };
};

/** The dialog's fields as a draft (kept in sessionStorage across the Discord login). */
export const draftOf = (input: {
  shard: string;
  method: AcquisitionMethod;
  rateMode: boolean;
  fields: MeasureFields;
  edits: ReportStats;
  tool: string | null;
  returnPath: string;
  reopen: boolean;
}): ReportDraft => ({
  shard: input.shard,
  method: input.method,
  mode: input.rateMode ? "rate" : "session",
  ...input.fields,
  stats: input.edits,
  tool: input.tool,
  reopen: input.reopen,
  returnPath: input.returnPath,
});

/** A draft's fields back, when it is for this shard (and its method is still one of the shard's). */
export const fromDraft = (
  draft: ReportDraft | null,
  shard: string,
  methods: readonly AcquisitionMethod[],
): { method: AcquisitionMethod | null; rateMode: boolean; fields: MeasureFields; edits: ReportStats; tool: string | null } | null => {
  if (!draft || draft.shard !== shard) return null;
  const method = methods.find((m) => m === draft.method) ?? null;
  return {
    method,
    rateMode: draft.mode === "rate",
    fields: { shards: draft.shards, hours: draft.hours, minutes: draft.minutes, perHour: draft.perHour },
    edits: draft.stats,
    tool: draft.tool,
  };
};

/** The prefill with the dialog's edits over it (edits stay for any later method that asks the same field). */
export const withEdits = (prefill: ReportStats, edits: ReportStats): ReportStats => {
  const out: ReportStats = { ...prefill };
  for (const key of Object.keys(prefill) as (ReportStatKey | "woodenBait")[]) if (key in edits) Object.assign(out, { [key]: edits[key] });
  return out;
};

/**
 * The optional tool (D16 §2 "Gear": stored, unused in v1, input for C10): item names and tiers from
 * hypixelskyblock.minecraft.wiki (research/rate-reports/mockup/tool-names.md). Methods without a tool have no select.
 */
export const TOOL_TIERS: Partial<Record<AcquisitionMethod, readonly string[]>> = {
  black_hole: ["Small Pocket Black Hole", "Medium Pocket Black Hole", "Large Pocket Black Hole"],
  lasso: ["Abysmal Lasso", "Vinerip Lasso", "Entangler Lasso", "Everstretch Lasso"],
  net: ["Basic Fishing Net", "Medium Fishing Net", "Turbo Fishing Net", "Gigantic Fishing Net"],
  trap: ["Small Huntrap", "Medium Huntrap", "Large Huntrap", "Greater Huntrap", "Astral Huntrap"],
};

/** The tool's kind, for the select's name ("Your Huntrap"). */
export const TOOL_KIND: Partial<Record<AcquisitionMethod, string>> = {
  black_hole: "black hole",
  lasso: "lasso",
  net: "fishing net",
  trap: "Huntrap",
};

/** The Discord name shown: the display name, else the username (Greenhouse userName). */
export const userName = (user: { username: string; global_name: string | null }): string => user.global_name || user.username;

/** Discord avatar (64 px), or Discord's default avatar for the account when it has none (Greenhouse avatarUrl). */
export const avatarUrl = (id: string, avatar: string | null): string => {
  if (avatar) return `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=64`;
  let index = "0";
  try {
    // BigInt() calls, not literals: the production build targets older browsers.
    index = ((BigInt(id) >> BigInt(22)) % BigInt(6)).toString();
  } catch {
    index = "0";
  }
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
};
