import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { withSearchParams } from "../links";
import type { Rarity, TypeFilter } from "./model";
import { QUERY_URL_DELAY_MS, readUrlFilters, shardParamOf, urlChanges } from "./urlState";

/**
 * The search, Rarity and Type, two-way with `?q=&rarity=&type=` (replace; `q` once typing pauses), and `?shard=`. A URL
 * this page didn't write (a link followed while it is open, back / forward) sets them again; every other parameter is kept.
 */
export const useShardsUrl = () => {
  const { search } = useLocation();
  const navigate = useNavigate();
  const [initial] = useState(() => readUrlFilters(search));
  const [query, setQuery] = useState(initial.q);
  /** The search as the URL has it (follows `query` once typing pauses). */
  const [urlQuery, setUrlQuery] = useState(initial.q);
  const [rarity, setRarity] = useState<Rarity | "all">(initial.rarity);
  const [type, setType] = useState<TypeFilter>(initial.type);

  /** The last search this page wrote or read; any other one comes from outside. */
  const handled = useRef(search);
  const latest = useRef(search);
  useEffect(() => {
    latest.current = search;
  });
  const write = useCallback(
    (changes: Record<string, string | null>) => {
      const current = latest.current;
      const next = withSearchParams(current, changes);
      // Also the base for another write before the router re-renders with this one.
      handled.current = latest.current = next;
      if (next !== current) navigate({ search: next }, { replace: true });
    },
    [navigate],
  );

  // A link followed while the page is open (or back / forward) sets the search and filters…
  useEffect(() => {
    if (search === handled.current) return;
    handled.current = search;
    const next = readUrlFilters(search);
    setQuery(next.q);
    setUrlQuery(next.q);
    setRarity(next.rarity);
    setType(next.type);
  }, [search]);
  // …and the search (once typing pauses) and the filters go into the URL.
  useEffect(() => {
    const timer = window.setTimeout(() => setUrlQuery(query), QUERY_URL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    write(urlChanges({ q: urlQuery, rarity, type }));
  }, [urlQuery, rarity, type, write]);

  const shardParam = shardParamOf(search);
  const clearShard = useCallback(() => write({ shard: null }), [write]);
  return { query, setQuery, rarity, setRarity, type, setType, shardParam, clearShard };
};
