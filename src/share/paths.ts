// What a share link's path and the page's inline payload look like (docs/revamp/share-links.md §2, §5): one copy for the
// Pages Function (functions/_lib/sharePage.ts), which reads /c/ and /s/ requests and inlines the share, and for the app
// (src/features/share), which reads the same routes and that payload. Pure: no DOM, React or Node APIs (the Function
// type-checks it under WebWorker types).

import { SHARE_MAX_CODE_LENGTH } from "./codec";

/** /s/<id>: 10 base62 characters (the API's ids). */
export const SHARE_ID_PATTERN = /^[0-9A-Za-z]{10}$/;
/** /c/<code>: a format character and base64url, no padding (the codec bounds the length). */
export const SHARE_CODE_PATTERN = /^[0-9A-Za-z_-]+$/;
/** The `<script id="ss-share" type="application/json">` the Function inlines: `{ code }` on /c/, `{ code, id }` on /s/. */
export const SS_SHARE_SCRIPT_ID = "ss-share";

export const isShareId = (id: unknown): id is string => typeof id === "string" && SHARE_ID_PATTERN.test(id);

/** True when the value can be what a link carries: shape and length only (the codec decides what it says). */
export const isShareCode = (code: unknown): code is string => typeof code === "string" && code.length <= SHARE_MAX_CODE_LENGTH && SHARE_CODE_PATTERN.test(code);
