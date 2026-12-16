// Opening a share link in the app (docs/revamp/share-links.md §4; the shared view of research/share/mockup/NOTES.md):
// /c/<code> or /s/<id> → a load plan → the code → a SharedSession, the model the shared view draws: the calculator state the
// link describes (run in memory, nothing saved), the banner's line and notes, and the error states. Pure, React-free; the
// only I/O is loadShareCode's API call for a stored link without an inline copy (fetch injected).
//
// D12: no result travels in a link, so the banner can't show before/after numbers. It says what differs instead: the data
// changed since the link was made, Normal's prices are today's, shards and pins that no longer resolve, the sender's own
// rates / prices / inventory the view uses, and that nothing here is saved.

import { stateFromShareInput, type SharedState, type ShareShardRef } from "../../share/appState";
import { cardTitle, sharedDateText, targetText } from "../../share/card";
import { decodeShare } from "../../share/codec";
import { isShareCode, isShareId, SS_SHARE_SCRIPT_ID } from "../../share/paths";
import type { ShareInput } from "../../share/types";
import type { Recipes, Shard } from "../../types/types";
import { loadStoredShare, type ShareClientDeps } from "./shareClient";
import {
  SHARED_ERROR_TEXT,
  SHARED_NOTES,
  SHARED_TEXT,
  sharedInventoryMeta,
  sharedMetaText,
  sharedReasonDetail,
  type CustomKind,
  type SharedErrorKind,
  type SharedErrorReason,
} from "./shareText";

// ─── Route and inline payload ─────────────────────────────────────────────────────────────────────

export type ShareRoute =
  | { kind: "code"; code: string }
  | { kind: "id"; id: string }
  /** Under /c/ or /s/ but not a code or an id (cut off, mangled by a chat app). */
  | { kind: "invalid"; prefix: "c" | "s"; value: string };

/** The share a route names: its prefix and the router's param, read as the Pages Function reads it (a trailing slash dropped, percent-decoded). */
export const shareRoute = (prefix: "c" | "s", param: string | undefined): ShareRoute => {
  let value = (param ?? "").replace(/\/+$/, "");
  try {
    value = decodeURIComponent(value);
  } catch {
    value = "";
  }
  if (prefix === "c" && isShareCode(value)) return { kind: "code", code: value };
  if (prefix === "s" && isShareId(value)) return { kind: "id", id: value };
  return { kind: "invalid", prefix, value };
};

/** The share a pathname names (/c/<code>, /s/<id>); null for any other path. */
export const shareRouteFrom = (pathname: string): ShareRoute | null => {
  const match = pathname.match(/^\/([cs])(?:\/(.*))?$/);
  return match ? shareRoute(match[1] === "c" ? "c" : "s", match[2]) : null;
};

/** What the Pages Function inlines (functions/_lib/sharePage.ts `ssShareScript`): `{ code }` on /c/, `{ code, id }` on /s/. */
export interface InlineShare {
  code: string;
  id?: string;
}

/** The part of `document` readInlineShare needs (tests pass a stub). */
export interface InlineShareDocument {
  getElementById(elementId: string): { textContent: string | null } | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The share the Function put in the page (`<script id="ss-share" type="application/json">`), or null when there is none
 * or it doesn't fit (not JSON, a code or id of the wrong shape). Never throws. Whether to trust it is the plan's call: only
 * when it names the route's share (shareLoadPlan).
 */
export const readInlineShare = (doc: InlineShareDocument | null | undefined): InlineShare | null => {
  try {
    const text = doc?.getElementById(SS_SHARE_SCRIPT_ID)?.textContent;
    if (!text) return null;
    const raw: unknown = JSON.parse(text);
    if (!isRecord(raw) || !isShareCode(raw.code)) return null;
    if (raw.id === undefined) return { code: raw.code };
    return isShareId(raw.id) ? { code: raw.code, id: raw.id } : null;
  } catch {
    return null;
  }
};

// ─── Errors ───────────────────────────────────────────────────────────────────────────────────────

/** A link that can't be opened: the error state that replaces the page body (h1 "Calculator", kit ErrorState, the way out). */
export interface SharedError {
  kind: SharedErrorKind;
  reason: SharedErrorReason;
  title: string;
  message: string;
  /** The reason in words, small: "Share link: incomplete". */
  detail: string;
  /** "newer": a primary Reload, and "Open the calculator" turns neutral. */
  reload: boolean;
  /** "unavailable": Try again (the API may answer next time). */
  retry: boolean;
}

const errorKindOf = (reason: SharedErrorReason): SharedErrorKind =>
  reason === "newer" ? "newer" : reason === "not-found" ? "gone" : reason === "unavailable" ? "unavailable" : "broken";

/** The error state for a reason: the decoder's (empty, too-long, newer, malformed, bounds) or the API's (not-found, unavailable). */
export const sharedError = (reason: SharedErrorReason): SharedError => {
  const kind = errorKindOf(reason);
  return { kind, reason, ...SHARED_ERROR_TEXT[kind], detail: sharedReasonDetail(reason), reload: kind === "newer", retry: kind === "unavailable" };
};

// ─── Load plan ────────────────────────────────────────────────────────────────────────────────────

export type ShareLoadPlan =
  /** The code is at hand (the URL, or the Function's inline copy of a stored one): open it now, no API. */
  | { kind: "open"; code: string; id?: string }
  /** /s/<id> without a trusted inline copy: the API first ("Opening the link…"). */
  | { kind: "fetch"; id: string }
  /** The route can't name a share. */
  | { kind: "error"; error: SharedError };

/**
 * How to get the code for a route. /c/ carries it; /s/ takes the inline copy only when its id is the route's (a stale or
 * foreign payload never opens another share), else asks the API. A broken /c/ path errors with the decoder's own reason
 * (empty, too long, incomplete); a malformed /s/ id is "not found", as the API would say.
 */
export const shareLoadPlan = (route: ShareRoute, inline: InlineShare | null): ShareLoadPlan => {
  switch (route.kind) {
    case "code":
      return { kind: "open", code: route.code };
    case "id":
      return inline?.id === route.id ? { kind: "open", code: inline.code, id: route.id } : { kind: "fetch", id: route.id };
    case "invalid": {
      if (route.prefix === "s") return { kind: "error", error: sharedError("not-found") };
      const decoded = decodeShare(route.value);
      return { kind: "error", error: sharedError(decoded.ok ? "malformed" : decoded.reason) };
    }
  }
};

export type ShareCodeResult = { ok: true; code: string; id?: string } | { ok: false; error: SharedError };

/** The code a plan leads to: at once, or from the API for /s/ (~5 s; 404 → "This link wasn’t found", else "unavailable"). Never throws. */
export const loadShareCode = async (plan: ShareLoadPlan, deps: ShareClientDeps = {}): Promise<ShareCodeResult> => {
  if (plan.kind === "error") return { ok: false, error: plan.error };
  if (plan.kind === "open") return plan.id ? { ok: true, code: plan.code, id: plan.id } : { ok: true, code: plan.code };
  const stored = await loadStoredShare(plan.id, deps);
  return stored.ok ? { ok: true, code: stored.code, id: plan.id } : { ok: false, error: sharedError(stored.kind) };
};

// ─── The session ──────────────────────────────────────────────────────────────────────────────────

/** What openShare reads from the loaded shards: ids both ways and names. */
export type SessionShard = ShareShardRef & Pick<Shard, "name">;

export interface OpenShareOptions {
  /** The stored link's id (/s/<id>), kept on the session. */
  id?: string;
  /**
   * Names of shards the loaded data no longer has, by internal id (a retired-shards table, when the app has one): a dropped
   * target is then named ("64x Python no longer exists…"); without a name it is counted. A shard this build's registry
   * doesn't know at all is a newer link's: counted as newer ("… reload to see it").
   */
  retiredNames?: Readonly<Record<string, string>>;
}

/** One banner note; `key` is stable per note (React keys, tests). */
export interface SharedNote {
  key: string;
  text: string;
  /** "warn": something in the link was left out. */
  tone: "info" | "warn";
}

export interface SharedSession {
  code: string;
  /** The stored link's id, or null for a /c/ link. */
  id: string | null;
  /** The decoded inputs (internal ids). */
  input: ShareInput;
  /**
   * The calculator state the link describes, in the loaded data's display ids, as the shared view runs it in memory: the
   * form (defaults + the link's settings; target fields projected by the calculator), targets, pins, custom rates /
   * prices and the inventory overlay. Nothing of it is saved.
   */
  state: SharedState;
  /** Use Inventory for the view: on when the link carries an inventory (used for this view only, never copied). */
  useInventory: boolean;
  /** The link's overlay this profile's calculation reads (Ironman → custom rates, Normal → custom prices), when it has any. */
  custom: { kind: CustomKind; count: number } | null;
  /** The banner's line: "1x Tiamat · Ironman · shared 16 Dec 2026" (what is shown: a dropped shard isn't counted). */
  meta: string;
  /** "shared 16 Dec 2026". */
  sharedDate: string;
  /** The banner's notes, in the mockup's order; always ends with "Changes here aren’t saved." */
  notes: SharedNote[];
  /** The settings column's INVENTORY meta: "Theirs · 240 types · 120 attributes" or "Not in this link". */
  inventoryMeta: string;
  /** The link was made with other fusion data or rates than this build's: the numbers are today's. */
  dataChanged: boolean;
  /**
   * What was left out: targets newer than this build (`newer`: past its registry), targets the data no longer has (named
   * ones as "64x Python", the rest counted), pins whose shard or recipe is gone or newer, and farm / buy pins on a shard the
   * link's own settings give no direct source (withoutSourcelessPins).
   */
  dropped: { newer: number; named: string[]; unnamed: number; pins: number };
}

export type SharedOpen = { ok: true; session: SharedSession } | { ok: false; error: SharedError };

/** The banner's notes for a session, in the mockup's order; always ends with "Changes here aren’t saved." */
const notesOf = ({ input, dataChanged, dropped, custom, state }: Omit<SharedSession, "notes">): SharedNote[] => [
  ...(dataChanged ? [{ key: "data-changed", text: SHARED_NOTES.dataChanged, tone: "info" as const }] : []),
  ...(input.profile === "normal" ? [{ key: "live-prices", text: SHARED_NOTES.livePrices, tone: "info" as const }] : []),
  ...(dropped.newer > 0 ? [{ key: "dropped-newer", text: SHARED_NOTES.droppedNewer(dropped.newer), tone: "warn" as const }] : []),
  ...dropped.named.map((target, i) => ({ key: `dropped-${i}`, text: SHARED_NOTES.droppedNamed(target), tone: "warn" as const })),
  ...(dropped.unnamed > 0 ? [{ key: "dropped-count", text: SHARED_NOTES.droppedCount(dropped.unnamed), tone: "warn" as const }] : []),
  ...(dropped.pins > 0 ? [{ key: "dropped-pins", text: SHARED_NOTES.droppedPins(dropped.pins), tone: "warn" as const }] : []),
  ...(custom
    ? [
        {
          key: "custom",
          text: custom.kind === "rates" ? SHARED_NOTES.customRates(custom.count) : SHARED_NOTES.customPrices(custom.count),
          tone: "info" as const,
        },
      ]
    : []),
  ...(state.inventory ? [{ key: "inventory", text: SHARED_NOTES.inventory(state.inventory.owned.size), tone: "info" as const }] : []),
  { key: "not-saved", text: SHARED_NOTES.notSaved, tone: "info" },
];

/**
 * The session without its farm / buy pins ("Farm instead", "Buy instead") on a shard the link's own settings give no direct
 * source (`hasDirectSource`, engine/pins.ts: a Normal link's pin on a shard without a price, Exclude Chameleon, a custom rate
 * of 0). The calculator would skip them anyway; here they are counted with the pins that no longer work ("1 pinned recipe
 * no longer works and was left out.") and left out of the view (and so of "Use in my calculator"). The same session when
 * there is none.
 */
export const withoutSourcelessPins = (session: SharedSession, hasDirectSource: (shardId: string) => boolean): SharedSession => {
  const pins = session.state.pins.filter((pin) => pin.recipe !== null || hasDirectSource(pin.shardId));
  const left = session.state.pins.length - pins.length;
  if (left === 0) return session;
  const next = { ...session, state: { ...session.state, pins }, dropped: { ...session.dropped, pins: session.dropped.pins + left } };
  return { ...next, notes: notesOf(next) };
};

/**
 * A share's code → the shared view's session, or its error state (a code that doesn't decode: broken / newer). `shards`
 * and `recipes` are the loaded data (display ids; the pins become the loaded recipe objects, as the calculator's own pins
 * hold), `dataVersion` the build's (`__SHARE_DATA_VERSION__`).
 */
export const openShare = (code: string, shards: readonly SessionShard[], recipes: Recipes, dataVersion: string, options: OpenShareOptions = {}): SharedOpen => {
  const decoded = decodeShare(code);
  if (!decoded.ok) return { ok: false, error: sharedError(decoded.reason) };
  const { input } = decoded;
  const state = stateFromShareInput(input, shards, recipes);
  const byInternal = new Set(shards.map((shard) => shard.internal_id));
  const nameOf = new Map(shards.map((shard) => [shard.id, shard.name]));

  // Targets left out for two reasons, said differently. A shard past this build's registry: the link is newer than this
  // page (the decoder counted it; it can't be named; a reload brings it). A shard the loaded data no longer has: removed
  // from the game, named from a retired-shards table when there is one, else counted.
  const newer = decoded.droppedTargets ?? 0;
  const named: string[] = [];
  let unnamed = 0;
  for (const target of input.targets) {
    if (byInternal.has(target.internalId)) continue;
    const name = options.retiredNames && Object.hasOwn(options.retiredNames, target.internalId) ? options.retiredNames[target.internalId] : undefined;
    if (name) named.push(targetText(name, target.quantity));
    else unnamed++;
  }

  const ironman = input.profile !== "normal";
  const customCount = ironman ? Object.keys(state.customRates ?? {}).length : (state.customPrices?.size ?? 0);
  const custom = customCount > 0 ? { kind: ironman ? ("rates" as const) : ("prices" as const), count: customCount } : null;
  const dataChanged = input.dataVersion !== dataVersion;
  // Pins the decoder dropped (a shard past the registry) and the ones the loaded data can't resolve, said as one line.
  const droppedPins = (decoded.droppedPins ?? 0) + state.droppedPins;

  const sharedDate = sharedDateText(input.sharedAt);
  const shown = state.targets.map((target) => ({ name: nameOf.get(target.shard) ?? target.shard, quantity: target.quantity }));
  const session: Omit<SharedSession, "notes"> = {
    code,
    id: options.id ?? null,
    input,
    state,
    useInventory: state.inventory !== null,
    custom,
    meta: sharedMetaText(cardTitle(shown), input.profile, sharedDate),
    sharedDate,
    inventoryMeta: state.inventory ? sharedInventoryMeta(state.inventory.owned.size, state.inventory.attributes.size) : SHARED_TEXT.inventoryNone,
    dataChanged,
    dropped: { newer, named, unnamed, pins: droppedPins },
  };
  return { ok: true, session: { ...session, notes: notesOf(session) } };
};
