import type { AcquisitionMethod } from "../../data/shardSourceTypes";
import type { ShardSource } from "../../data/shardSourceTypes";
import { METHOD_WORDS } from "../shard/methodWords";
import { fmtRate } from "../shard/sheetFormat";

// "Report your rate" (D16): the dialog's words, as the owner approved them with the mockup (2026-12-16,
// research/rate-reports/mockup/NOTES.md "Every new user-facing string"; casing counts) and the time formats they use.
// Pure: the dialog and its tests read it.

const nf0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A multiplier in "900 ÷ 5.21". */
export const fmtMultiplier = (m: number): string => nf2.format(m);

/** "5 min ago", "3 hr ago" within a day, else "on 12 Dec" (local date). */
export const whenText = (atMs: number, nowMs: number): string => {
  const minutes = Math.max(0, Math.round((nowMs - atMs) / 60_000));
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const d = new Date(atMs);
  return `on ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

/** A wait: "5 h", "21 h", "12 min", "40 s". */
export const waitText = (seconds: number): string => {
  const s = Math.max(1, Math.ceil(seconds));
  if (s >= 3600) return `${Math.round(s / 3600)} h`;
  if (s >= 60) return `${Math.ceil(s / 60)} min`;
  return `${s} s`;
};

/** The method in the switch: "Fishing" for shards fished without bait (owner 2026-12-16), else the site's words. */
export const methodLabel = (method: AcquisitionMethod, source: ShardSource | undefined): string =>
  method === "fishing" && !source?.bait ? "Fishing" : METHOD_WORDS[method];

export const DIALOG = {
  title: "Report your rate for",
  hintTitle: "Report your rate",
  hintLabel: "About rate reports",
  hint: "What you got in an ordinary session (no event or Hotspot) and the stats you had. SkyShards divides your stats out to get a base rate; a review compares every player's reports before the calculator's number changes. Only the number of players who reported is public, never your name.",
  account: "Account",
  method: "Method",
  got: "What you got",
  counts: "What it counts as",
  stats: "Your stats for this method",
  cancel: "Cancel",
  close: "Close",
  login: "Log in to report",
  send: "Send report",
  sending: "Sending…",
  checkStats: "Check your stats first",
  enterFirst: "Enter what you got first",
  keptNote: "Your report is kept while you log in.",
  loading: "Loading the shard…",
} as const;

export const ACCOUNT = {
  needLogin: "You need to log in with Discord to report.",
  privacy: "Only your Discord name and avatar are used (the account must be at least 30 days old).",
  checking: "Checking your login…",
  loggedInAs: "Logged in as",
  logout: "Log out",
  tooNew: "Your Discord account must be at least 30 days old to report rates.",
  banned: "This Discord account can't send reports.",
  expired: "Your login expired. Log in with Discord again.",
} as const;

export const GOT = {
  modeLabel: "How you measured it",
  session: "Session",
  perHour: "Per hour",
  shardsLabel: "Shards you got",
  shardsIn: "shards in",
  hoursLabel: "Hours",
  minutesLabel: "Minutes",
  rateLabel: "Your rate per hour",
  perHourUnit: "per hour",
  hint: "10 min or more. Count every shard you got, fortune extras included.",
  rateHint: "Your average from a tracker mod, every shard included.",
  /** Replaces the 10-minute hint on slow shards; the length scales with the rate ("10 h or more" at 0.44/hr). */
  slow: (rate: number, length: string) => `Slow shard: about ${fmtRate(rate)}/hr at your stats, so report a session of ${length} or more.`,
  yourReport: (perHour: number, when: string | null) => `Your report: ${fmtRate(perHour)}/hr${when ? ` ${when}` : ""}`,
  replaces: "A new report replaces it.",
  delete: "Delete",
  checkingMine: "Checking your earlier reports…",
  cooldown: (shard: string, ago: string, left: string) => `You reported ${shard} ${ago}: you can change it in ${left}.`,
} as const;

/** How long a slow shard's session should be: about 4 shards at your rate, at least an hour, at most a day. */
export const slowLength = (ratePerHour: number): string => {
  const hours = Math.min(24, Math.max(1, Math.ceil(4 / ratePerHour)));
  return hours === 1 ? "an hour" : `${hours} h`;
};

export const STATS = {
  fromCalculator: "from your calculator settings",
  imported: (ago: string) => `imported ${ago}`,
  edited: "changed here only",
  reset: "Use calculator settings",
  hintTitle: "Your stats for this method",
  hintLabel: "About your stats for this method",
  hint: "Only the stats this method uses, as you had them during the session. They start from your calculator settings (so from your import); edits here are for this report only and never change the calculator.",
  hunterFortune: "Hunting Fortune",
  safariFortune: "Safari Hunting Fortune",
  woodenBait: "Used Wooden Bait",
  noBait: "Without Wooden Bait the report is kept, but only reports with bait set the base rate.",
  /** The button next to it says "Import from Hypixel" (the reviewers: don't repeat its words). */
  defaults: "These are the calculator's defaults: enter the stats you had.",
  importAction: "Import from Hypixel",
  level: (name: string) => `${name} level`,
  tool: "Tool (optional)",
  toolNone: "Not given",
  toolLabel: (kind: string) => `Your ${kind}`,
  toolMeta: "Saved with the report for later; it doesn't change the numbers yet.",
} as const;

export const COUNTS = {
  enter: "Enter what you got to see the base rate it counts as.",
  /** [before, the base (bold), after]. */
  base: (base: number, perHour: number, m: number) =>
    [`Counts as a base rate of `, `${fmtRate(base)}/hr`, ` (${fmtRate(perHour)} ÷ ${fmtMultiplier(m)} from your stats).`] as const,
  methodBase: (method: string, base: number, perHour: number, m: number) =>
    [`Counts as a ${method} base rate of `, `${fmtRate(base)}/hr`, ` (${fmtRate(perHour)} ÷ ${fmtMultiplier(m)} from your stats).`] as const,
  today: (rate: number, atStats: number) => `The calculator uses ${fmtRate(rate)}/hr, ${fmtRate(atStats)}/hr at these stats.`,
  todayOther: (rate: number, method: string) => `The calculator's base is for ${method}: ${fmtRate(rate)}/hr.`,
  far: (ratio: number) =>
    `${nf0.format(Math.round(ratio >= 1 ? ratio : 1 / ratio))}× ${ratio >= 1 ? "above" : "below"} today's base rate: check the shards and the time.`,
  badStats: (m: number) => `Check your stats: they multiply the base rate by ${fmtMultiplier(m)} (8 at most).`,
  hintTitle: "What it counts as",
  hintLabel: "About what it counts as",
  hint: "Your rate divided by what your stats multiply a base rate by (the calculator's own model) is a base rate: the number the calculator starts from. Reports only change the calculator after a review.",
} as const;

export const ERRORS = {
  daily: (left: string) => `You've sent 20 reports today. Try again in ${left}.`,
  ip: (left: string) => `Too many reports right now. Try again in ${left}.`,
  /** Import's sentence (owner 2026-12-16). */
  network: "Could not reach the SkyShards server. Check your connection.",
  unavailable: "Reporting is unavailable right now.",
  rejected: (first: string) => `The server didn't accept this report: ${first}`,
  deleteFailed: (shard: string) => `Couldn't delete your ${shard} report`,
  tryAgain: "Try again",
} as const;

export const DONE = {
  sent: "Report sent",
  updated: "Report updated",
  thanks: "Thanks! Your report counts once the rates are reviewed.",
  latest: (shard: string) => `Only your latest ${shard} report counts; change or delete it here any time.`,
  countsAs: "counts as a base of",
  /** Only when the dialog was closed before the answer came (the frame is the confirmation otherwise). */
  toastBody: (shard: string, perHour: number, method: string) => `${shard}: ${fmtRate(perHour)}/hr with ${method}`,
  /** The dialog was closed before a refusal came back (new, not in the approved list: tell the owner). */
  notSent: "Report not sent",
  deleted: (shard: string) => `Deleted your ${shard} report`,
  undo: "Undo",
} as const;
