import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useToast } from "../../components";
import { CALCULATOR_LINK_PARAMS, describeUnknownShards, parseCalculatorParams, withSearchParams, type CalculatorDeepLink } from "../../features/links";
import { useShards } from "../../hooks";
import type { Shard } from "../../types/types";

const DROP_LINK_PARAMS = Object.fromEntries(CALCULATOR_LINK_PARAMS.map((key) => [key, null]));

/**
 * Calculator deep links (PLAN §4.4): `/?shard=<slug>&qty=<n>` and `/?targets=<slug>:<n>,…`. Once the shards have
 * loaded, the link is handed to `apply` (on load, and again whenever a link is followed while the page is open),
 * then its parameters are removed from the URL (replace): the form is the state from then on, so a reload or a
 * later edit is never overridden by the link. A link that names no known shard leaves the form alone and says so.
 */
export const useCalculatorDeepLink = (apply: (link: CalculatorDeepLink<Shard>) => void) => {
  const { search } = useLocation();
  const navigate = useNavigate();
  const { shards } = useShards();
  const { toast } = useToast();
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });
  // The link already applied (StrictMode runs effects twice; the URL changes only after the navigate below).
  const handled = useRef<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(search);
    if (!CALCULATOR_LINK_PARAMS.some((key) => params.has(key))) {
      handled.current = null;
      return;
    }
    if (shards.length === 0 || handled.current === search) return;
    handled.current = search;
    const { link, unknown } = parseCalculatorParams(params, shards);
    if (link) applyRef.current(link);
    if (unknown.length > 0) toast({ id: "calculator-link", title: describeUnknownShards(unknown), variant: "warning" });
    navigate({ search: withSearchParams(params, DROP_LINK_PARAMS) }, { replace: true });
  }, [search, shards, navigate, toast]);
};
