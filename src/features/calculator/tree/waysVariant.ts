// Dev only, for the judge (owner 2026-12-09: "idk try both and determine which is better"): `?ways=dialog` shows variant B
// (the inspector's top groups + "All N groups" opening the Alternative Recipes dialog) instead of variant A (all groups in
// place). Read once, when the calculator loads. The lead removes the variant that loses.

export type WaysVariant = "inline" | "dialog";

export const WAYS_VARIANT: WaysVariant =
  import.meta.env.DEV && typeof location !== "undefined" && new URLSearchParams(location.search).get("ways") === "dialog" ? "dialog" : "inline";
