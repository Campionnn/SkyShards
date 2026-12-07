import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCalculatorState } from "../../hooks/useCalculatorState";
import { useYou } from "../profile/useYou";
import { setInventory, setOwnedAttributes, setProfileMeta } from "../profile/youStore";
import type { ImportRowKey } from "./fields";
import { fetchHuntingStats, isValidUsername, profilesInPickerOrder, type HuntingProfile, type HuntingStatsResponse } from "./huntingImport";
import { setLastUndo, type HypixelImportRequest } from "./importHost";
import {
  importErrorOf,
  initialUsername,
  keepsResponse,
  rateLimitedUntil,
  rowTickState,
  tickedChangeCount,
  tickedKeys,
  tickedLevels,
  ticksOf,
  withLevelTick,
  withTick,
  writeImport,
  type ImportErrorState,
  type RowTickState,
  type TickOverrides,
} from "./importSession";
import { rememberChoices, rememberedChoices, type ManualChoices, type ManualSource, type ManualValue } from "./manualSources";
import { loadImportContext, type ImportContext } from "./mapping";
import { applyPreview, buildPreview, type ImportCurrent, type ImportPreview } from "./preview";

export interface HuntingImportSession {
  username: string;
  setUsername: (username: string) => void;
  /** The username field holds a valid Minecraft name. */
  canImport: boolean;
  /** Fetches the username field's player (Hypixel's active profile). Does nothing while rate limited. */
  load: () => void;
  /** Fetches another profile of the answered player; the current preview stays on screen while it loads. */
  selectProfile: (profileId: string) => void;
  /** Stops a load in flight. */
  cancel: () => void;
  loading: boolean;
  error: ImportErrorState | null;
  /** Forgets the error (e.g. once a rate limit's countdown is over). */
  dismissError: () => void;
  /**
   * The rate limit's deadline while its error is shown (ms since epoch; the Import button's countdown, see
   * `secondsUntil`): a past time means it is over (the UI's timer notices, then `dismissError`). Null otherwise.
   */
  retryAt: number | null;
  response: HuntingStatsResponse | null;
  /** The answered player's profiles, Hypixel's active one first. */
  profiles: HuntingProfile[];
  /** The answer against the player's current form, inventory and attributes; null until an answer is there. */
  preview: ImportPreview | null;
  /** Sources Hypixel doesn't share (the answer's list). */
  manual: readonly ManualSource[];
  /** The player's manual settings (a source left out = its default; read with `manualValue`). */
  choices: ManualChoices;
  setChoice: (id: string, value: ManualValue) => void;
  /** Every manual source back to its default. */
  resetChoices: () => void;
  /** The ticked rows (Shard Levels while any of its levels is ticked). */
  ticked: ReadonlySet<ImportRowKey>;
  /** A row's checkbox: "on", "off", or "mixed" (Shard Levels with some of its levels ticked). */
  rowState: (key: ImportRowKey) => RowTickState;
  /** Ticks (true), unticks (false) or flips one row; Shard Levels: all its changed levels (mixed → on). */
  toggle: (key: ImportRowKey, ticked?: boolean) => void;
  /** The ticked shard levels (form keys such as "crocodileLevel"); only changed levels have a tick. */
  tickedLevels: ReadonlySet<string>;
  levelTicked: (levelKey: string) => boolean;
  toggleLevel: (levelKey: string, ticked?: boolean) => void;
  /** Ticked rows that change something (a mixed Shard Levels row is one). */
  tickedChanges: number;
  /** A preview is shown and no load is running. */
  canApply: boolean;
  /**
   * Writes the ticked rows (and levels) at once (form, inventory, owned attributes, import meta, manual settings) and
   * returns Undo, or null when there is nothing to apply. The calculator recalculates once (its outside-form effect).
   * The Undo is also kept as the last import's (importHost `useLastImportUndo`, "Undo import"): running it from either
   * place clears it there; the next apply replaces it.
   */
  apply: () => (() => void) | null;
}

const NO_SOURCES: readonly ManualSource[] = [];

/**
 * The state of the "Import from Hypixel" dialog (IMP-05…10), without any UI. `request` is the app-wide request
 * (importHost.ts): a new one starts over (username from it or the last import; `autoStart` fetches at once), null
 * stops any load. Nothing is written until `apply`.
 */
export const useHuntingImport = (request: HypixelImportRequest | null): HuntingImportSession => {
  const { form, setForm } = useCalculatorState();
  const inventory = useYou((you) => you.inventory);
  const ownedAttributes = useYou((you) => you.ownedAttributes);
  const meta = useYou((you) => you.profileMeta);

  const [username, setUsername] = useState(() => initialUsername(request, meta));
  const [response, setResponse] = useState<HuntingStatsResponse | null>(null);
  const [context, setContext] = useState<ImportContext | null>(null);
  const [error, setError] = useState<ImportErrorState | null>(null);
  const [loading, setLoading] = useState(false);
  const [choices, setChoices] = useState<ManualChoices>({});
  const [overrides, setOverrides] = useState<TickOverrides>(() => new Map());
  const abortRef = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  }, []);

  const start = useCallback(async (name: string, profileId?: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    // Another player's answer goes; the same player's stays visible while the next one loads.
    setResponse((previous) => (keepsResponse(previous, name) ? previous : null));
    try {
      const [next, ctx] = await Promise.all([fetchHuntingStats(name, profileId, { signal: controller.signal }), loadImportContext()]);
      if (controller.signal.aborted) return;
      setResponse(next);
      setContext(ctx);
      // Mojang's spelling of the name, unless the field was changed to another name meanwhile.
      setUsername((typed) => (typed.trim().toLowerCase() === next.username.toLowerCase() ? next.username : typed));
      setChoices(rememberedChoices(next.manual));
      setOverrides(new Map());
    } catch (failure) {
      if (controller.signal.aborted) return;
      const state = importErrorOf(failure);
      if (state) setError(state);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, []);

  // A new request starts over; none (closed) stops any load. Read through refs: only the request's id matters here.
  const requestRef = useRef(request);
  requestRef.current = request;
  const metaRef = useRef(meta);
  metaRef.current = meta;
  const requestId = request?.id ?? null;
  useEffect(() => {
    const current = requestRef.current;
    if (current === null) return void stop();
    const name = initialUsername(current, metaRef.current);
    setUsername(name);
    setResponse(null);
    setError(null);
    setOverrides(new Map());
    if (current.autoStart && isValidUsername(name)) void start(name, current.profileId);
    else stop();
  }, [requestId, start, stop]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // A rate limit blocks both until its time is over (the UI's Import is aria-disabled meanwhile; Enter still lands here).
  const load = useCallback(() => {
    if (rateLimitedUntil(error) === null) void start(username.trim());
  }, [start, username, error]);
  const selectProfile = useCallback(
    (profileId: string) => {
      if (response && rateLimitedUntil(error) === null) void start(response.username, profileId);
    },
    [start, response, error],
  );
  const dismissError = useCallback(() => setError(null), []);

  const current = useMemo<ImportCurrent>(() => ({ form, inventory, ownedAttributes }), [form, inventory, ownedAttributes]);
  const preview = useMemo(
    () => (response && context ? buildPreview(response, current, context, meta, choices) : null),
    [response, context, current, meta, choices],
  );
  const ticked = useMemo(() => tickedKeys(preview, overrides), [preview, overrides]);
  const levels = useMemo(() => tickedLevels(preview, overrides), [preview, overrides]);
  const profiles = useMemo(() => (response ? profilesInPickerOrder(response.profiles) : []), [response]);

  const rowState = useCallback((key: ImportRowKey) => rowTickState(preview, overrides, key), [preview, overrides]);
  const toggle = useCallback((key: ImportRowKey, value?: boolean) => setOverrides((previous) => withTick(previous, preview, key, value)), [preview]);
  const levelTicked = useCallback((levelKey: string) => levels.has(levelKey), [levels]);
  const toggleLevel = useCallback(
    (levelKey: string, value?: boolean) => setOverrides((previous) => withLevelTick(previous, preview, levelKey, value)),
    [preview],
  );
  const setChoice = useCallback((id: string, value: ManualValue) => setChoices((previous) => ({ ...previous, [id]: value })), []);
  const resetChoices = useCallback(() => setChoices({}), []);

  const canApply = preview !== null && !loading;
  const apply = useCallback(() => {
    if (!canApply || preview === null) return null;
    const undo = writeImport(
      applyPreview(preview, ticksOf(preview, overrides)),
      choices,
      { form, inventory, ownedAttributes, meta },
      { setForm, setInventory, setOwnedAttributes, setProfileMeta, rememberChoices },
    );
    setOverrides(new Map());
    return setLastUndo(undo);
  }, [canApply, preview, overrides, choices, form, inventory, ownedAttributes, meta, setForm]);

  return {
    username,
    setUsername,
    canImport: isValidUsername(username),
    load,
    selectProfile,
    cancel: stop,
    loading,
    error,
    dismissError,
    // The deadline itself (not "until now"): it stays while the error does, so the UI can tell when the wait is over.
    retryAt: error?.status === 429 ? error.retryAt : null,
    response,
    profiles,
    preview,
    manual: response?.manual ?? NO_SOURCES,
    choices,
    setChoice,
    resetChoices,
    ticked,
    rowState,
    toggle,
    tickedLevels: levels,
    levelTicked,
    toggleLevel,
    tickedChanges: tickedChangeCount(preview, ticked),
    canApply,
    apply,
  };
};
