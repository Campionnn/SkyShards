import { useSyncExternalStore } from "react";
import type { AcquisitionMethod } from "../../data/shardSourceTypes";

/**
 * Who opens "Report your rate" (D16): the shard sheet's line (Ironman under Your rate, Normal under How to get it), the
 * "You reported … · Change" variant, and the app shell after a Discord login brings the player back with a draft
 * (features/rates/reportDraft.ts). They all call `openRateReport`; the one app-wide dialog (its lazy host, mounted once in
 * the layout) shows whatever was asked last. Like `features/import/importHost.ts`: no React state, so any code can ask,
 * and this module stays tiny (the dialog, the report model and the API client load only when it opens).
 */

export interface RateReportOptions {
  /** The shard's internal id (`SHARD_GHOST`): renumber-safe, the API's key. */
  shard: string;
  /** Preselect this method (default: the shard's base-rate method, or the draft's). */
  method?: AcquisitionMethod;
  /** Back from a Discord login: fill the dialog from the saved draft. */
  fromDraft?: boolean;
}

export interface RateReportRequest extends RateReportOptions {
  /** Changes with every `openRateReport` call, so asking again (even for the same shard) starts over. */
  id: number;
}

let request: RateReportRequest | null = null;
let lastId = 0;
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of [...listeners]) listener();
};

/** For `useSyncExternalStore` (and tests). */
export const subscribeRateReport = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The open request, or null while the dialog is closed. */
export const getRateReportRequest = (): RateReportRequest | null => request;

/** Opens the report dialog for a shard, or starts it over when it is open already. */
export const openRateReport = (options: RateReportOptions): void => {
  request = {
    id: ++lastId,
    shard: options.shard,
    ...(options.method ? { method: options.method } : {}),
    ...(options.fromDraft ? { fromDraft: true } : {}),
  };
  emit();
};

/** Closes the report dialog. */
export const closeRateReport = (): void => {
  if (request === null) return;
  request = null;
  emit();
};

/** The open request, for the host. */
export const useRateReportRequest = (): RateReportRequest | null => useSyncExternalStore(subscribeRateReport, getRateReportRequest, getRateReportRequest);
