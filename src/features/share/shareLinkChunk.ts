// The Share popover's link code as one lazy chunk (shareRun.ts loads it before the click): the model (codec, registry,
// app state → ShareInput) and the API client (short /s/ links, image pre-render). Kept out of the calculator's first chunk.

export { shareLinkFromCalculator } from "./shareLinkFromCalculator";
export { makeShareLink, prepareShareImage } from "./shareClient";
