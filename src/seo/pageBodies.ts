// The text crawlers and visitors without JavaScript read on the built pages (S6, 2026-12-15): each page's own
// <noscript> body, in place of index.html's generic one (staticPages.ts swaps it in).
//   - /shards/<slug>: the shard's attribute and lore, how to get it, base rate, rarity/family/type, a few recipes that
//     make it and a few shards it is used in (all linked), and links to Recipes, the calculator and the Shards page;
//   - /shards and /recipes: a link to every shard page, grouped by rarity.
// Every other route keeps index.html's noscript.
//
// Pure (no DOM, no React, no fetch): vite.config.ts imports it and passes the parsed data files. No engine runs at build
// time, so the lists follow fixed rules, and the output depends only on the data, never on its key or list order:
//   - Made from: mirrored pairs (A+B, B+A) counted once; recipes that make 2 first, then the ones with fewer fusion-only
//     inputs (base rate 0), then by the inputs' shard ids (rarity, number). The page shows, in that order, recipes that
//     share no input with one shown before (so it does not list five recipes with the same catalyst), then the rest;
//   - Used in: one row per result; results with a recipe that makes 2 first, then by the result's rarity, then the
//     most recipes, then by shard id;
//   - the index pages: by rarity (Common … Legendary), then by name.

import { SHARD_RARITIES, calculatorLink, recipesLink, shardPageLink, shardSlug, shardsLink } from "../features/links/shardLinks";
import type { ShardDescriptions } from "../types/shardDescription";
import type { FusionJson } from "../types/types";
import { compareShardKeys } from "../utilities/shardKeys";
import { SITE_ROUTES } from "./routes";
import { rateText, segmentsText } from "./shardPages";
import { escapeAttr, escapeHtml } from "./staticPages";

/** The Recipes page's h1 in its noscript body: the page's own h1 (owner, S6 decision 6). */
export const RECIPES_H1 = "Recipes";
/** The Shards page's h1 (SettingsPage). */
export const SHARDS_H1 = "Shard Overview, Rates and Prices";

/** Recipes listed under "Made from" on a shard page. */
export const MADE_FROM_SHOWN = 5;
/** Results listed under "Used in" on a shard page. */
export const USED_IN_SHOWN = 8;

export interface PageBodyData {
  fusion: Pick<FusionJson, "shards" | "recipes">;
  rates: Readonly<Record<string, number>>;
  descriptions: ShardDescriptions;
}

interface FusionRow {
  output: string;
  /** In shard-id order, so a mirrored pair is the same row. */
  inputs: [string, string];
  /** Shards one fusion makes (2 for a special fusion). */
  quantity: number;
}

interface UsedInRow {
  output: string;
  recipes: number;
  /** One of the recipes makes 2. */
  special: boolean;
}

const RARITY_WORD: Readonly<Record<string, string>> = { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic", legendary: "Legendary" };
const rarityWord = (rarity: string): string => RARITY_WORD[rarity] ?? rarity.charAt(0).toUpperCase() + rarity.slice(1);
/** Known rarities in game order; an unknown one sorts after Legendary. */
const rarityRank = (rarity: string): number => {
  const index = (SHARD_RARITIES as readonly string[]).indexOf(rarity);
  return index < 0 ? SHARD_RARITIES.length : index;
};

const PRIVATE_USE = /[\uE000-\uF8FF]/g;
/** Text for HTML: stat glyphs (private-use characters) dropped, whitespace collapsed, then escaped. */
const text = (value: string): string => escapeHtml(value.replace(PRIVATE_USE, "").replace(/\s+/g, " ").trim());
const link = (href: string, label: string): string => `<a href="${escapeAttr(href)}">${text(label)}</a>`;
const list = (items: readonly string[]): string => (items.length ? `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>` : "");
const count = (n: number, word: string): string => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
/** Plain code-unit order of lowercased names, so the order is the same on every machine. */
const byName = (a: string, b: string): number => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};

/** Every recipe by output, mirrored pairs once and recipes with an unknown shard left out, sorted for "Made from". */
const madeFromRows = ({ fusion, rates }: PageBodyData): Map<string, FusionRow[]> => {
  const known = (id: string) => Object.hasOwn(fusion.shards, id);
  const fusionOnly = (row: FusionRow) => row.inputs.filter((id) => !((rates[id] ?? 0) > 0)).length;
  const byOutput = new Map<string, FusionRow[]>();
  for (const output of Object.keys(fusion.recipes)) {
    if (!known(output)) continue;
    const rows = new Map<string, FusionRow>();
    for (const [quantityKey, pairs] of Object.entries(fusion.recipes[output])) {
      const quantity = parseInt(quantityKey, 10);
      if (!(quantity > 0)) continue;
      for (const pair of pairs) {
        if (!known(pair[0]) || !known(pair[1])) continue;
        const inputs = [...pair].sort(compareShardKeys) as [string, string];
        const key = `${inputs[0]}+${inputs[1]}x${quantity}`;
        if (!rows.has(key)) rows.set(key, { output, inputs, quantity });
      }
    }
    const sorted = [...rows.values()].sort(
      (a, b) =>
        b.quantity - a.quantity || fusionOnly(a) - fusionOnly(b) || compareShardKeys(a.inputs[0], b.inputs[0]) || compareShardKeys(a.inputs[1], b.inputs[1]),
    );
    if (sorted.length) byOutput.set(output, sorted);
  }
  return byOutput;
};

/** Per input: the results it is used in (sorted for "Used in") and its number of recipes. */
const usedInRows = (fusion: PageBodyData["fusion"], madeFrom: ReadonlyMap<string, FusionRow[]>): Map<string, { rows: UsedInRow[]; recipes: number }> => {
  const groups = new Map<string, Map<string, UsedInRow>>();
  for (const rows of madeFrom.values()) {
    for (const row of rows) {
      for (const input of new Set(row.inputs)) {
        let byOutput = groups.get(input);
        if (!byOutput) groups.set(input, (byOutput = new Map()));
        let group = byOutput.get(row.output);
        if (!group) byOutput.set(row.output, (group = { output: row.output, recipes: 0, special: false }));
        group.recipes++;
        if (row.quantity > 1) group.special = true;
      }
    }
  }
  const rank = (id: string) => rarityRank(fusion.shards[id].rarity);
  const result = new Map<string, { rows: UsedInRow[]; recipes: number }>();
  for (const [input, byOutput] of groups) {
    const rows = [...byOutput.values()].sort(
      (a, b) => Number(b.special) - Number(a.special) || rank(a.output) - rank(b.output) || b.recipes - a.recipes || compareShardKeys(a.output, b.output),
    );
    result.set(input, { rows, recipes: rows.reduce((sum, row) => sum + row.recipes, 0) });
  }
  return result;
};

/** The first `n` rows that share no input with a row picked before, then the rest in order. */
const pickVaried = (rows: readonly FusionRow[], n: number): FusionRow[] => {
  const picked: FusionRow[] = [];
  const inputs = new Set<string>();
  for (const row of rows) {
    if (picked.length >= n) break;
    if (row.inputs.some((id) => inputs.has(id))) continue;
    picked.push(row);
    for (const id of row.inputs) inputs.add(id);
  }
  for (const row of rows) {
    if (picked.length >= n) break;
    if (!picked.includes(row)) picked.push(row);
  }
  return picked;
};

/** "2x <a>Caiman</a> + 5x <a>Ghost</a> (makes 2)": amounts from fuse_amount, like the app's recipe rows. */
const recipeHtml = (fusion: PageBodyData["fusion"], row: FusionRow): string => {
  const input = (id: string) => `${fusion.shards[id].fuse_amount}x ${link(shardPageLink(fusion.shards[id]), fusion.shards[id].name)}`;
  return `${input(row.inputs[0])} + ${input(row.inputs[1])}${row.quantity > 1 ? ` (makes ${row.quantity})` : ""}`;
};

const shardBody = (data: PageBodyData, id: string, madeFrom: readonly FusionRow[], usedIn: { rows: UsedInRow[]; recipes: number } | undefined): string => {
  const { fusion, rates, descriptions } = data;
  const shard = fusion.shards[id];
  const name = shard.name;
  const record = Object.hasOwn(descriptions, id) ? descriptions[id] : undefined;
  const rate = rates[id] ?? 0;
  const parts: string[] = [`<h1>${text(`${name} Shard`)}</h1>`];

  const lore = record ? segmentsText(record.description) : "";
  if (record?.title) parts.push(`<p><strong>${text(`${record.title} I → X`)}</strong>${lore ? `: ${text(lore)}` : ""}</p>`);
  else if (lore) parts.push(`<p>${text(lore)}</p>`);

  const source = rate > 0 ? `Base rate ${rateText(rate)} per hour` : madeFrom.length ? "Only from fusion" : "No base rate";
  parts.push(
    list([`Rarity: ${rarityWord(shard.rarity)}`, `Family: ${shard.family}`, `Type: ${shard.type}`, `${shard.fuse_amount} per fusion`, source].map(text)),
  );

  const howToGet = (record?.how_to_hunt ?? []).map(segmentsText).filter(Boolean);
  if (howToGet.length) parts.push(`<h2>How to get it</h2>${list(howToGet.map(text))}`);

  if (madeFrom.length) {
    const shown = pickVaried(madeFrom, MADE_FROM_SHOWN);
    const lead = `${count(madeFrom.length, "recipe")} ${madeFrom.length === 1 ? "makes" : "make"} ${name}${madeFrom.length > shown.length ? ", for example" : ""}:`;
    parts.push(`<h2>Made from</h2><p>${text(lead)}</p>${list(shown.map((row) => recipeHtml(fusion, row)))}`);
  }

  if (usedIn?.rows.length) {
    const shown = usedIn.rows.slice(0, USED_IN_SHOWN);
    const lead = `${name} is used in ${count(usedIn.recipes, "recipe")} for ${count(usedIn.rows.length, "shard")}${usedIn.rows.length > shown.length ? ", for example" : ""}:`;
    const rows = shown.map((row) => `${link(shardPageLink(fusion.shards[row.output]), fusion.shards[row.output].name)} (${count(row.recipes, "recipe")})`);
    parts.push(`<h2>Used in</h2><p>${text(lead)}</p>${list(rows)}<p>${link(recipesLink(shard, "in"), `Every recipe that uses ${name}`)}</p>`);
  }

  const links = [link(calculatorLink(shard), `Calculate ${name}`), link(recipesLink(shard, "out"), `Recipes for ${name}`), link(shardsLink(), "All shards")];
  parts.push(`<p>${links.join(" · ")}</p>`);
  return parts.join("");
};

/** Shard ids grouped by rarity (Common … Legendary), each group by name. */
const byRarity = (fusion: PageBodyData["fusion"]): { rarity: string; ids: string[] }[] => {
  const groups = new Map<string, string[]>();
  for (const id of Object.keys(fusion.shards)) {
    const rarity = fusion.shards[id].rarity;
    const ids = groups.get(rarity);
    if (ids) ids.push(id);
    else groups.set(rarity, [id]);
  }
  return [...groups]
    .sort(([a], [b]) => rarityRank(a) - rarityRank(b) || byName(a, b))
    .map(([rarity, ids]) => ({ rarity, ids: ids.sort((a, b) => byName(fusion.shards[a].name, fusion.shards[b].name) || compareShardKeys(a, b)) }));
};

const routeDescription = (path: string): string => SITE_ROUTES.find((route) => route.path === path)?.description ?? "";

const indexBody = (h1: string, description: string, fusion: PageBodyData["fusion"], item: (id: string) => string): string =>
  `<h1>${text(h1)}</h1>${description ? `<p>${text(description)}</p>` : ""}${byRarity(fusion)
    .map(({ rarity, ids }) => `<h2>${text(`${rarityWord(rarity)} shards`)}</h2>${list(ids.map(item))}`)
    .join("")}`;

/** A shard's place in the recipes, by the same rules as its page's "Made from" and "Used in" (the shard page's Discord card). */
export interface ShardFusionFacts {
  /** Recipes that make it (mirrored pairs once). */
  madeFrom: number;
  /** The first recipes its page shows, as input id pairs (varied inputs first). */
  examples: [string, string][];
  /** Recipes that use it as an input, and how many different shards those make. */
  usedInRecipes: number;
  usedInShards: number;
}

/** Every shard's ShardFusionFacts (with `examples` recipe pairs each) and the number of recipes in all. */
export const shardFusionFacts = (
  data: Pick<PageBodyData, "fusion" | "rates">,
  examples: number,
): { shards: Map<string, ShardFusionFacts>; recipes: number } => {
  const madeFrom = madeFromRows({ ...data, descriptions: {} });
  const usedIn = usedInRows(data.fusion, madeFrom);
  const shards = new Map<string, ShardFusionFacts>();
  let recipes = 0;
  for (const id of Object.keys(data.fusion.shards).sort(compareShardKeys)) {
    const rows = madeFrom.get(id) ?? [];
    recipes += rows.length;
    const uses = usedIn.get(id);
    shards.set(id, {
      madeFrom: rows.length,
      examples: pickVaried(rows, examples).map((row): [string, string] => [row.inputs[0], row.inputs[1]]),
      usedInRecipes: uses?.recipes ?? 0,
      usedInShards: uses?.rows.length ?? 0,
    });
  }
  return { shards, recipes };
};

/**
 * Every page's own noscript body, by path: "/shards", "/recipes" and "/shards/<slug>" for each shard. Paths not in the
 * map keep index.html's noscript.
 */
export const pageBodies = (data: PageBodyData): Map<string, string> => {
  const { fusion, descriptions } = data;
  const madeFrom = madeFromRows(data);
  const usedIn = usedInRows(fusion, madeFrom);
  const bodies = new Map<string, string>();

  bodies.set(
    "/shards",
    indexBody(SHARDS_H1, routeDescription("/shards"), fusion, (id) => {
      const title = Object.hasOwn(descriptions, id) ? descriptions[id].title : "";
      return `${link(shardPageLink(fusion.shards[id]), fusion.shards[id].name)}${title ? `: ${text(title)}` : ""}`;
    }),
  );
  bodies.set(
    "/recipes",
    indexBody(RECIPES_H1, routeDescription("/recipes"), fusion, (id) => {
      const name = fusion.shards[id].name;
      const recipes = madeFrom.get(id)?.length ?? 0;
      return recipes
        ? `${link(shardPageLink(fusion.shards[id]), `How to make ${name}`)} (${count(recipes, "recipe")})`
        : link(shardPageLink(fusion.shards[id]), `How to get ${name}`);
    }),
  );
  for (const id of Object.keys(fusion.shards).sort(compareShardKeys)) {
    bodies.set(`/shards/${shardSlug(fusion.shards[id])}`, shardBody(data, id, madeFrom.get(id) ?? [], usedIn.get(id)));
  }
  return bodies;
};
