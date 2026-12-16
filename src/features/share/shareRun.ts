// One "share run" (S8 lane share-popover): the link for a set of options, copied to the clipboard inside the click that
// asked for it. Safari takes a clipboard write only in the click's own task (not after an await), so:
// - the link code (shareLinkChunk: the model, the codec, the API client) is preloaded before the click (the button asks for
//   it once it is usable, and again on hover / focus / press); with it loaded, a /c/ link is built and written at once;
// - a link that isn't known in the click (a long one waits for the API's /s/ link; the code not loaded yet) is written
//   as a ClipboardItem whose data is the promise of the text — the browsers' way to copy something that arrives later in
//   the same gesture — or, without ClipboardItem, when it arrives (Chrome and Firefox still allow it within seconds).
//
// This module is in the calculator's first chunk with the Share button: no codec here, only types and the loader.

import { copyText } from "../../utilities/clipboard";
import type { ShareLinkError } from "./shareClient";
import type { CalculatorShareSource, ShareLinkModel, ShareOptions } from "./shareLinkFromCalculator";

/** What the lazy link chunk exports (shareLinkChunk.ts). */
export type ShareLinkFns = typeof import("./shareLinkChunk");

export type ShareLinkOk = Extract<ShareLinkModel, { ok: true }>;

let loaded: ShareLinkFns | null = null;
let loading: Promise<ShareLinkFns> | null = null;

/** Loads the link code once (a failed load is retried on the next call). */
export const loadShareLink = (): Promise<ShareLinkFns> => {
  loading ??= import("./shareLinkChunk").then(
    (fns) => (loaded = fns),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
};

/** Starts loading the link code without waiting (and without an unhandled rejection if it fails). */
export const preloadShareLink = (): void => {
  loadShareLink().catch(() => {});
};

/**
 * Writes `text` to the clipboard from inside the current task. A promised text goes as a ClipboardItem holding the promise
 * (else, or when that is refused, written when it arrives). Resolves true when the clipboard took it; never rejects.
 */
export const writeClipboard = (text: string | Promise<string>): Promise<boolean> => {
  const later = () => Promise.resolve(text).then(copyText);
  try {
    if (typeof text === "string")
      return copyText(text).then(
        () => true,
        () => false,
      );
    const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    if (typeof ClipboardItem === "function" && typeof clipboard?.write === "function") {
      const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
      blob.catch(() => {});
      return clipboard.write([new ClipboardItem({ "text/plain": blob })]).then(
        () => true,
        () =>
          later().then(
            () => true,
            () => false,
          ),
      );
    }
    return later().then(
      () => true,
      () => false,
    );
  } catch {
    return later().then(
      () => true,
      () => false,
    );
  }
};

/**
 * The link the field holds: the /c/ link (`code`), the API's short /s/ link (`short`), or, when the API couldn't make one,
 * the long /c/ link (`fallback`: it works, but Discord shows no card for it). `share` names it for the image and the card.
 */
export interface RunLink {
  kind: "code" | "short" | "fallback";
  url: string;
  share: { code: string } | { id: string };
  /** Why there is no short link (`fallback`). */
  error?: ShareLinkError;
}

export interface ShareRun {
  options: ShareOptions | undefined;
  /** The model, known in the click when the link code was loaded (else null until `ready`). */
  model: ShareLinkOk | null;
  /** The link, known in the click for a /c/ link (else null until `ready`). */
  link: RunLink | null;
  /** The model and the link once both are known; null when there is nothing to share or the run was stopped. Never rejects. */
  ready: Promise<{ model: ShareLinkOk; link: RunLink } | null>;
  /** Whether the clipboard took the link. Never rejects. */
  copied: Promise<boolean>;
  /** Stops the run (the popover closed): a pending short link isn't copied any more. */
  stop: () => void;
}

const codeLink = (model: ShareLinkOk): RunLink => ({ kind: "code", url: model.codeUrl, share: { code: model.code } });

/** A long link → the API's /s/ link, a shorter canonical /c/ link, or (the API failed) the long /c/ link. */
const resolveLink = async (model: ShareLinkOk, fns: ShareLinkFns, site: string | undefined, signal: AbortSignal): Promise<RunLink> => {
  if (!model.long) return codeLink(model);
  const answer = await fns.makeShareLink(model.code, { site, signal });
  if (answer.ok && answer.kind === "s") return { kind: "short", url: answer.url, share: { id: answer.id } };
  if (answer.ok) return { kind: "code", url: answer.url, share: { code: answer.url.slice(answer.url.lastIndexOf("/c/") + 3) } };
  return { ...codeLink(model), kind: "fallback", error: answer.error };
};

/**
 * Builds the link for `source` with `options` and copies it, starting in the calling task (call it from the click). Also
 * asks the API to draw the Discord image of a /c/ link (fire and forget: a stored /s/ link was drawn when it was stored).
 */
export const startShareRun = (source: CalculatorShareSource, options?: ShareOptions, fns: ShareLinkFns | null = loaded): ShareRun => {
  const controller = new AbortController();
  const signal = controller.signal;
  const now = fns ? fns.shareLinkFromCalculator(source, options) : null;
  const model = now?.ok ? now : null;
  const link = model && !model.long ? codeLink(model) : null;
  const code = fns ? Promise.resolve(fns) : loadShareLink();
  const ready: ShareRun["ready"] =
    model && link
      ? Promise.resolve({ model, link })
      : code
          .then(async (f) => {
            const built = now ?? f.shareLinkFromCalculator(source, options);
            if (!built.ok || signal.aborted) return null;
            const resolved = await resolveLink(built, f, source.site, signal);
            return signal.aborted ? null : { model: built, link: resolved };
          })
          .catch(() => null);
  const copied = writeClipboard(
    link
      ? link.url
      : ready.then((done) => {
          if (!done) throw new Error("No link to copy");
          return done.link.url;
        }),
  );
  void ready.then((done) => {
    if (done && done.link.kind === "code") void code.then((f) => f.prepareShareImage(done.link.share));
  });
  return { options, model, link, ready, copied, stop: () => controller.abort() };
};
