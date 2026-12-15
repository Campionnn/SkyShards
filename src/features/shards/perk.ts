import { GLYPH_REGEX } from "../../data/glyphMap";
import { isRangeSegment, type Segment, type ShardDescRecord } from "../../types/shardDescription";
import { formatRangeValue } from "../../utilities/segments";

// The row's second line (critique P1-1, labels R8): the attribute with its level range and what it does, as the old cards
// said it — "Nature Elemental I → X · Grants 2→20 ♥ Health." — so a "health" search shows why a row matched. The segments
// for the coloured line, the plain text for its `title` (the line truncates).

const GLYPH_ALL = new RegExp(GLYPH_REGEX.source, "g");

/** desc.json's description without its trailing "Buffed by … attribute." tag (as ShardDescription shows it). */
export const effectSegments = (segments: readonly Segment[]): Segment[] => {
  const at = segments.findIndex((seg) => !isRangeSegment(seg) && typeof seg.t === "string" && seg.t.trimStart().toLowerCase().startsWith("buffed by"));
  if (at === -1) return [...segments];
  let end = at;
  while (end > 0) {
    const prev = segments[end - 1];
    if (!isRangeSegment(prev) && typeof prev.t === "string" && prev.t.trim() === "") end--;
    else break;
  }
  return segments.slice(0, end);
};

/** The segments as plain text ("Grants 2→20 Health."): glyphs dropped, spaces collapsed. */
export const segmentsText = (segments: readonly Segment[]): string =>
  segments
    .map((seg) => {
      if (isRangeSegment(seg)) return `${formatRangeValue(seg.range[0])}→${formatRangeValue(seg.range[1])}${seg.unit}`;
      return typeof seg.t === "string" ? seg.t.replace(GLYPH_ALL, "") : "";
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/** The levels every attribute spans. */
export const LEVEL_RANGE = "I → X";

/** The whole effect line as text (the `title` of the truncated line): "Nature Elemental I → X · Grants 2→20 Health." */
export const effectTitle = (record: ShardDescRecord) => `${record.title} ${LEVEL_RANGE} · ${segmentsText(effectSegments(record.description))}`;
