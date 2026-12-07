// The global shard search (connected-site S-LINK-08, PLAN §4.5): what the header field and Ctrl+K find. Pure (no React,
// no DOM): an index over the shard list, the ranking, highlight ranges and the rarity grouping the list shows.
//
// A shard is found by its name, its display id (E33), its attribute title from desc.json ("Hunter's Pressure"), its
// internal id where that differs from the name (SHARD_NIGHT_SQUID → "Night Squid", Inkling's old name) and, last, its
// family. Case, spaces, apostrophes and punctuation never matter: "hunters pressure" = "Hunter's Pressure",
// "glacite-walker" = "glacitewalker" = "Glacite Walker".
//
// Titles load lazily in the app (data/shardDescriptions.ts): an index built without them finds names, ids, internal
// ids and families; the one built once they arrive adds the titles and reuses the rest (cached per shard list).

import type { Shard } from "../../types/types";
import { SHARD_RARITIES } from "../links";

/** What the search reads from a shard. */
export type SearchableShard = Pick<Shard, "id" | "name" | "rarity" | "internal_id" | "family">;

/** Each shard's attribute title by display id; `ShardDescriptions` (desc.json) fits. */
export type ShardTitles = Readonly<Record<string, { readonly title?: string } | undefined>>;

export type SearchField = "name" | "id" | "attribute" | "internal" | "family";

/** A matched span of a hit's `text`, [start, end) in string indices, for bolding. */
export interface MatchRange {
  start: number;
  end: number;
}

export interface ShardSearchHit<T extends SearchableShard = Shard> {
  shard: T;
  /** The field the best match was in. */
  matchedOn: SearchField;
  /** That field's text as shown: the name, "E33", "Hunter's Pressure", "Night Squid", "Squid Family". */
  text: string;
  /** Where the query matched in `text`, in order (one span; one per word when words were typed out of order). */
  ranges: MatchRange[];
  /** The shard's attribute title once titles have loaded, whatever matched (a row's second line). */
  attribute?: string;
  /** Lower is better: one of `SEARCH_TIERS`. */
  tier: number;
}

export interface ShardSearchGroup<T extends SearchableShard = Shard> {
  /** "common" … "legendary". */
  rarity: string;
  /** "Common" … "Legendary". */
  title: string;
  /** Best first. */
  hits: ShardSearchHit<T>[];
  /** Matches of this rarity, including those the limits left out. */
  total: number;
}

export interface ShardSearchResult<T extends SearchableShard = Shard> {
  /** The query as typed, trimmed: "No shard matches “…”". */
  query: string;
  /** By rarity, Common … Legendary (like the Shards index); groups without hits are left out. */
  groups: ShardSearchGroup<T>[];
  /** The groups' hits in display order: the listbox's options. */
  hits: ShardSearchHit<T>[];
  /**
   * The best match overall: the row to make active. It can sit in a later group than `hits[0]`: "gho" lists Golden
   * Ghoul (Common) first but selects Ghost (Epic), whose name starts with it.
   */
  best: ShardSearchHit<T> | null;
  /** `best`'s position in `hits`; -1 when nothing matched. */
  bestIndex: number;
  /** Every match, including those the limits left out. */
  total: number;
}

export interface ShardSearchOptions {
  /** Most hits shown per rarity group (default 8). */
  perGroup?: number;
  /** Most hits shown in all (default 30). */
  limit?: number;
  /**
   * One ranked list, best match first (the header search, connected-site critique P1-3): `hits` are the best `limit`
   * overall, `perGroup` doesn't apply, `groups` is empty and `best` is `hits[0]`. Default false: grouped by rarity.
   */
  flat?: boolean;
}

export const SEARCH_LIMITS = { perGroup: 8, limit: 30 } as const;

/**
 * The ranking, best first. A shard ranks by its best field. Names win, then an exact id, then attribute titles, then
 * internal ids; text found inside a word only counts after every match at the start of a word. Ties go to the lower
 * rarity, then the name. Exact = the whole field; prefix = the field starts with the query; word = a later word does.
 */
export const SEARCH_TIERS = {
  nameExact: 0,
  namePrefix: 1,
  nameWord: 2,
  idExact: 3,
  attributeExact: 4,
  attributePrefix: 5,
  attributeWord: 6,
  internalExact: 7,
  internalPrefix: 8,
  internalWord: 9,
  /** "e3" → E30…E39 (a letter and digits only). */
  idPrefix: 10,
  /** Inside a word ("host" in Ghost; 2+ characters), or every typed word starting a word of the name in another order. */
  nameSubstring: 11,
  attributeSubstring: 12,
  internalSubstring: 13,
  /** A word of the family starts with the query (3+ characters; "and", "family" and "Unknown Family" don't count). */
  family: 14,
} as const;

/** Queries longer than this are cut (no field is anywhere near as long). */
const MAX_QUERY_LENGTH = 100;
/** Text inside a word needs this many characters: one letter is inside nearly every name. */
const MIN_SUBSTRING = 2;
const MIN_FAMILY = 3;
const FAMILY_SKIP_WORDS: ReadonlySet<string> = new Set(["and", "family"]);

// ─── Normalising ──────────────────────────────────────────────────────────────────────────────────

/** A text prepared for matching: only lowercase letters and digits, with the way back to the original text. */
interface Field {
  readonly text: string;
  /** Lowercase a–z and 0–9 only: "Hunter's Pressure" → "hunterspressure". */
  readonly key: string;
  /** key index → text index (for highlight ranges in the original text). */
  readonly at: readonly number[];
  /** Key indices where a word starts, ascending ("hunterspressure" → 0, 7). */
  readonly starts: readonly number[];
}

/** Apostrophes join ("Hunter's" = "Hunters"); every other non-letter separates words. */
const APOSTROPHE = /['’‘`´]/;
const DIACRITICS = /[\u0300-\u036f]/g;

const isKeyChar = (c: string) => (c >= "a" && c <= "z") || (c >= "0" && c <= "9");

const toField = (text: string, skipWords?: ReadonlySet<string>): Field => {
  let key = "";
  const at: number[] = [];
  const starts: number[] = [];
  let boundary = true;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (APOSTROPHE.test(char)) continue;
    let kept = false;
    const lower = char.toLowerCase();
    // ASCII fast path; anything else is folded ("é" → "e").
    for (const c of isKeyChar(lower) ? lower : lower.normalize("NFKD").replace(DIACRITICS, "")) {
      if (!isKeyChar(c)) continue;
      if (boundary) starts.push(key.length);
      boundary = false;
      key += c;
      at.push(i);
      kept = true;
    }
    if (!kept) boundary = true;
  }
  const kept = skipWords ? starts.filter((start, j) => !skipWords.has(key.slice(start, starts[j + 1] ?? key.length))) : starts;
  return { text, key, at, starts: kept };
};

/** The typed text: the field form plus its words, and the id form ("E 33" → "e33"). */
interface Query {
  key: string;
  words: string[];
  id: string;
  /** Looks like the start of a display id: a letter and digits ("e3", "c1-"). */
  idLike: boolean;
}

/** A pasted internal id ("SHARD_NIGHT_SQUID") searches without its prefix (no shard's name starts with "Shard"). */
const INTERNAL_PREFIX = /^shard[_\s-]+(?=\S)/i;

const toQuery = (typed: string): Query => {
  const raw = typed.replace(INTERNAL_PREFIX, "");
  const { key, starts } = toField(raw);
  const id = raw.toLowerCase().replace(/\s+/g, "");
  return { key, words: starts.map((start, j) => key.slice(start, starts[j + 1] ?? key.length)), id, idLike: /^[a-z]\d+(?:-\d*)?$/.test(id) };
};

// ─── Matching ─────────────────────────────────────────────────────────────────────────────────────

const EXACT = 0;
const PREFIX = 1;
const WORD = 2;
const SUBSTRING = 3;
type Kind = typeof EXACT | typeof PREFIX | typeof WORD | typeof SUBSTRING;

interface FieldMatch {
  kind: Kind;
  ranges: MatchRange[];
}

/** The text span of `length` key characters from key index `from`. */
const span = (field: Field, from: number, length: number): MatchRange => ({ start: field.at[from], end: field.at[from + length - 1] + 1 });

/** Every typed word starts a word of the field, in any order ("walker glacite"); null unless 2+ words. */
const matchWords = (field: Field, words: readonly string[]): MatchRange[] | null => {
  if (words.length < 2) return null;
  const ranges: MatchRange[] = [];
  for (const word of words) {
    const start = field.starts.find((s) => field.key.startsWith(word, s));
    if (start === undefined) return null;
    ranges.push(span(field, start, word.length));
  }
  ranges.sort((a, b) => a.start - b.start);
  // Overlaps ("gho ghost") merge into one span.
  const merged: MatchRange[] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
};

const matchField = (field: Field, query: Query, substring: boolean): FieldMatch | null => {
  const { key } = query;
  for (const start of field.starts) {
    if (!field.key.startsWith(key, start)) continue;
    const kind = start > 0 ? WORD : key.length === field.key.length ? EXACT : PREFIX;
    return { kind, ranges: [span(field, start, key.length)] };
  }
  if (!substring) {
    const ranges = matchWords(field, query.words);
    return ranges ? { kind: WORD, ranges } : null;
  }
  const at = key.length >= MIN_SUBSTRING ? field.key.indexOf(key) : -1;
  if (at >= 0) return { kind: SUBSTRING, ranges: [span(field, at, key.length)] };
  const ranges = matchWords(field, query.words);
  return ranges ? { kind: SUBSTRING, ranges } : null;
};

const NAME_TIERS = [SEARCH_TIERS.nameExact, SEARCH_TIERS.namePrefix, SEARCH_TIERS.nameWord, SEARCH_TIERS.nameSubstring] as const;
const ATTRIBUTE_TIERS = [SEARCH_TIERS.attributeExact, SEARCH_TIERS.attributePrefix, SEARCH_TIERS.attributeWord, SEARCH_TIERS.attributeSubstring] as const;
const INTERNAL_TIERS = [SEARCH_TIERS.internalExact, SEARCH_TIERS.internalPrefix, SEARCH_TIERS.internalWord, SEARCH_TIERS.internalSubstring] as const;

// ─── The index ────────────────────────────────────────────────────────────────────────────────────

/** Everything about a shard but its title (built once per shard list). */
interface BaseEntry<T extends SearchableShard> {
  shard: T;
  name: Field;
  /** Lowercase display id. */
  id: string;
  /** Only when it says something the name doesn't. */
  internal: Field | null;
  family: Field | null;
  /** Position in SHARD_RARITIES (unknown rarities after Legendary). */
  rarity: number;
  /** Lowercase name, for ties. */
  sortName: string;
}

interface Entry<T extends SearchableShard> extends BaseEntry<T> {
  attribute: Field | null;
}

export interface ShardSearchIndex<T extends SearchableShard = Shard> {
  readonly shards: readonly T[];
  /** Whether attribute titles are in (they load after the shard list). */
  readonly hasTitles: boolean;
  readonly entries: readonly Entry<T>[];
}

const RARITY_INDEX: ReadonlyMap<string, number> = new Map(SHARD_RARITIES.map((rarity, i) => [rarity, i]));
const rarityIndex = (rarity: string) => RARITY_INDEX.get(rarity) ?? SHARD_RARITIES.length;

/** "SHARD_NIGHT_SQUID" → "Night Squid". */
const internalName = (internalId: string) =>
  internalId
    .replace(/^SHARD_/i, "")
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");

const toBaseEntry = <T extends SearchableShard>(shard: T): BaseEntry<T> => {
  const name = toField(shard.name);
  const internal = toField(internalName(shard.internal_id));
  const family = /^\s*unknown family\s*$/i.test(shard.family) ? null : toField(shard.family, FAMILY_SKIP_WORDS);
  return {
    shard,
    name,
    id: shard.id.toLowerCase(),
    internal: internal.key && internal.key !== name.key ? internal : null,
    family: family?.starts.length ? family : null,
    rarity: rarityIndex(shard.rarity),
    sortName: shard.name.toLowerCase(),
  };
};

const baseCache = new WeakMap<readonly SearchableShard[], readonly BaseEntry<SearchableShard>[]>();
const plainCache = new WeakMap<readonly SearchableShard[], ShardSearchIndex<SearchableShard>>();
const titledCache = new WeakMap<readonly SearchableShard[], WeakMap<ShardTitles, ShardSearchIndex<SearchableShard>>>();

/**
 * The search index over `shards`, with the attribute titles when given (null while they load). Cached per list and
 * titles object, so calling it on every render is cheap; the titled index reuses the untitled one's work.
 */
export const createShardSearchIndex = <T extends SearchableShard>(shards: readonly T[], titles?: ShardTitles | null): ShardSearchIndex<T> => {
  const cached = titles ? titledCache.get(shards)?.get(titles) : plainCache.get(shards);
  if (cached) return cached as unknown as ShardSearchIndex<T>;

  let base = baseCache.get(shards) as readonly BaseEntry<T>[] | undefined;
  if (!base) {
    base = shards.map(toBaseEntry);
    baseCache.set(shards, base);
  }
  const entries: Entry<T>[] = base.map((entry) => {
    const title = titles?.[entry.shard.id]?.title?.trim();
    const attribute = title ? toField(title) : null;
    return { ...entry, attribute: attribute?.key ? attribute : null };
  });
  const index: ShardSearchIndex<T> = { shards, hasTitles: !!titles, entries };

  const stored = index as unknown as ShardSearchIndex<SearchableShard>;
  if (titles) {
    let byTitles = titledCache.get(shards);
    if (!byTitles) titledCache.set(shards, (byTitles = new WeakMap()));
    byTitles.set(titles, stored);
  } else {
    plainCache.set(shards, stored);
  }
  return index;
};

// ─── Searching ────────────────────────────────────────────────────────────────────────────────────

/** Nothing found (or nothing typed), with the query echoed. */
export const emptyShardSearchResult = <T extends SearchableShard = Shard>(query = ""): ShardSearchResult<T> => ({
  query: query.trim(),
  groups: [],
  hits: [],
  best: null,
  bestIndex: -1,
  total: 0,
});

interface Ranked<T extends SearchableShard> {
  hit: ShardSearchHit<T>;
  entry: Entry<T>;
}

interface Candidate {
  tier: number;
  matchedOn: SearchField;
  text: string;
  ranges: MatchRange[];
}

const better = (a: Candidate | null, b: Candidate | null): Candidate | null => (b && (!a || b.tier < a.tier) ? b : a);

/** A text field's match as a candidate: `tiers` maps exact / prefix / word / substring to the field's tiers. */
const fieldCandidate = (field: Field | null, query: Query, matchedOn: SearchField, tiers: readonly number[], substring = true): Candidate | null => {
  const match = field ? matchField(field, query, substring) : null;
  return field && match ? { tier: tiers[match.kind], matchedOn, text: field.text, ranges: match.ranges } : null;
};

const idCandidate = (entry: BaseEntry<SearchableShard>, query: Query): Candidate | null => {
  const { id } = entry.shard;
  if (query.id === entry.id) return { tier: SEARCH_TIERS.idExact, matchedOn: "id", text: id, ranges: [{ start: 0, end: id.length }] };
  if (query.idLike && entry.id.startsWith(query.id))
    return { tier: SEARCH_TIERS.idPrefix, matchedOn: "id", text: id, ranges: [{ start: 0, end: query.id.length }] };
  return null;
};

const FAMILY_TIERS = [SEARCH_TIERS.family, SEARCH_TIERS.family, SEARCH_TIERS.family, SEARCH_TIERS.family] as const;

/** The shard's best match, or null. */
const rank = <T extends SearchableShard>(entry: Entry<T>, query: Query): ShardSearchHit<T> | null => {
  let best = fieldCandidate(entry.name, query, "name", NAME_TIERS);
  // A match at the start of the name or of one of its words beats every other field.
  if (!best || best.tier > SEARCH_TIERS.nameWord) {
    best = better(best, idCandidate(entry, query));
    best = better(best, fieldCandidate(entry.attribute, query, "attribute", ATTRIBUTE_TIERS));
    best = better(best, fieldCandidate(entry.internal, query, "internal", INTERNAL_TIERS));
    if (query.key.length >= MIN_FAMILY) best = better(best, fieldCandidate(entry.family, query, "family", FAMILY_TIERS, false));
  }
  if (!best) return null;
  const hit: ShardSearchHit<T> = { shard: entry.shard, ...best };
  if (entry.attribute) hit.attribute = entry.attribute.text;
  return hit;
};

const byRank = <T extends SearchableShard>(a: Ranked<T>, b: Ranked<T>) =>
  a.hit.tier - b.hit.tier || a.entry.rarity - b.entry.rarity || (a.entry.sortName < b.entry.sortName ? -1 : a.entry.sortName > b.entry.sortName ? 1 : 0);

const titleCase = (rarity: string) => rarity.charAt(0).toUpperCase() + rarity.slice(1);

/**
 * The shards matching `query`, ranked (SEARCH_TIERS) and grouped by rarity for display, at most `perGroup` per group
 * and `limit` in all (the best ones). An empty query finds nothing.
 */
export const searchShardIndex = <T extends SearchableShard>(
  index: ShardSearchIndex<T>,
  query: string,
  options: ShardSearchOptions = {},
): ShardSearchResult<T> => {
  const typed = query.trim().slice(0, MAX_QUERY_LENGTH);
  const parsed = toQuery(typed);
  if (!parsed.key) return emptyShardSearchResult(typed);

  const ranked: Ranked<T>[] = [];
  for (const entry of index.entries) {
    const hit = rank(entry, parsed);
    if (hit) ranked.push({ hit, entry });
  }
  if (ranked.length === 0) return emptyShardSearchResult(typed);
  ranked.sort(byRank);

  const perGroup = Math.max(1, options.perGroup ?? SEARCH_LIMITS.perGroup);
  const limit = Math.max(1, options.limit ?? SEARCH_LIMITS.limit);
  if (options.flat) {
    const hits = ranked.slice(0, limit).map(({ hit }) => hit);
    return { query: typed, groups: [], hits, best: hits[0], bestIndex: 0, total: ranked.length };
  }
  const groups = new Map<string, ShardSearchGroup<T>>();
  let shown = 0;
  for (const { hit } of ranked) {
    const { rarity } = hit.shard;
    let group = groups.get(rarity);
    if (!group) groups.set(rarity, (group = { rarity, title: titleCase(rarity), hits: [], total: 0 }));
    group.total++;
    if (shown < limit && group.hits.length < perGroup) {
      group.hits.push(hit);
      shown++;
    }
  }
  // Common … Legendary (an unknown rarity after them, in the order it first ranked: the sort is stable).
  const shownGroups = [...groups.values()].sort((a, b) => rarityIndex(a.rarity) - rarityIndex(b.rarity)).filter((group) => group.hits.length > 0);
  const hits = shownGroups.flatMap((group) => group.hits);
  const best = ranked[0].hit;
  return { query: typed, groups: shownGroups, hits, best, bestIndex: hits.indexOf(best), total: ranked.length };
};

// ─── Display ──────────────────────────────────────────────────────────────────────────────────────

export interface HighlightSegment {
  text: string;
  /** Bold it. */
  match: boolean;
}

/** `text` cut at `ranges` (a hit's `text` and `ranges`), for rendering the match in bold. */
export const highlightSegments = (text: string, ranges: readonly MatchRange[]): HighlightSegment[] => {
  const segments: HighlightSegment[] = [];
  let at = 0;
  for (const { start, end } of [...ranges].sort((a, b) => a.start - b.start)) {
    const from = Math.max(at, Math.min(start, text.length));
    const to = Math.min(end, text.length);
    if (to <= from) continue;
    if (from > at) segments.push({ text: text.slice(at, from), match: false });
    segments.push({ text: text.slice(from, to), match: true });
    at = to;
  }
  if (at < text.length) segments.push({ text: text.slice(at), match: false });
  return segments;
};
