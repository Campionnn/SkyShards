import { useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { Segment, ShardDescRecord, TextSegment } from "../../types/shardDescription";
import { isRangeSegment } from "../../types/shardDescription";
import { formatRangeValue } from "../../utilities/segments";
import { GLYPH_MAP, GLYPH_REGEX } from "../../data/glyphMap";
import { cn } from "./cn";
import { StatGlyph } from "./StatGlyph";

// desc.json paints descriptions and lore in Minecraft's 16 text colours. Several of them fail AA on the site's dark
// surfaces (dark_red 2.3:1), so each name maps to its `--color-mc-*` display token (index.css @theme, contrast-tested
// in tokens.test.ts). Full literal class strings: Tailwind only generates what it finds in the source.
const MC_TEXT: Readonly<Record<string, string>> = {
  black: "text-mc-black", // design-guard-ignore: Minecraft's colour name (an mc token), not the palette's black
  dark_blue: "text-mc-dark-blue",
  dark_green: "text-mc-dark-green",
  dark_aqua: "text-mc-dark-aqua",
  dark_red: "text-mc-dark-red",
  dark_purple: "text-mc-dark-purple",
  gold: "text-mc-gold",
  gray: "text-mc-gray",
  dark_gray: "text-mc-dark-gray",
  blue: "text-mc-blue",
  green: "text-mc-green",
  aqua: "text-mc-aqua",
  red: "text-mc-red",
  light_purple: "text-mc-light-purple",
  yellow: "text-mc-yellow",
  white: "text-mc-white", // design-guard-ignore: Minecraft's colour name (an mc token), not the palette's white
};

/** A segment colour ("dark_red", "#rrggbb" or none = gray) as a class, or an inline colour for a hex value. */
const colourOf = (c: string | undefined): { className?: string; color?: string } => {
  const key = (c ?? "gray").trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(key)) return { color: key };
  return { className: MC_TEXT[key] ?? MC_TEXT.gray };
};

function textStyle(seg: TextSegment, color: string | undefined): CSSProperties {
  const style: CSSProperties = {};
  if (color) style.color = color;
  if (seg.bold) style.fontWeight = 600;
  if (seg.italic) style.fontStyle = "italic";
  const decorations = [seg.underlined && "underline", seg.strikethrough && "line-through"].filter(Boolean);
  if (decorations.length) style.textDecoration = decorations.join(" ");
  if (seg.obfuscated) style.filter = "blur(2px)";
  return style;
}

const SegmentSpan = ({ seg }: { seg: Segment }) => {
  const { className, color } = colourOf(seg.c);
  if (isRangeSegment(seg)) {
    const [low, high] = seg.range;
    return (
      <span className={className} style={color ? { color } : undefined}>
        {formatRangeValue(low)}→{formatRangeValue(high)}
        {seg.unit}
      </span>
    );
  }
  if (typeof seg.t !== "string") return null;
  const parts = seg.t.split(GLYPH_REGEX);
  return (
    <span className={className} style={textStyle(seg, color)}>
      {parts.map((part, i) => (part in GLYPH_MAP ? <StatGlyph key={i} char={part} /> : part))}
    </span>
  );
};

/**
 * A line of desc.json segments in its Minecraft colours (on the AA display tokens). `renderSegment` may replace a
 * text segment (the shard sheet turns shard names into labels); returning undefined keeps the default.
 */
export const SegmentText = ({ segments, renderSegment }: { segments: readonly Segment[]; renderSegment?: (seg: TextSegment, index: number) => ReactNode }) => (
  <span>
    {segments.map((seg, i) => {
      const custom = renderSegment && !isRangeSegment(seg) && typeof seg.t === "string" ? renderSegment(seg, i) : undefined;
      return custom === undefined ? <SegmentSpan key={i} seg={seg} /> : <span key={i}>{custom}</span>;
    })}
  </span>
);

// Drops the trailing "Buffed by <attribute> attribute." tag appended to some descriptions,
// along with any whitespace-only segments that precede it.
function stripBuffedBy(segments: Segment[]): Segment[] {
  const idx = segments.findIndex((seg) => !isRangeSegment(seg) && typeof seg.t === "string" && seg.t.trimStart().toLowerCase().startsWith("buffed by"));
  if (idx === -1) return segments;
  let end = idx;
  while (end > 0) {
    const prev = segments[end - 1];
    if (!isRangeSegment(prev) && typeof prev.t === "string" && prev.t.trim() === "") end--;
    else break;
  }
  return segments.slice(0, end);
}

const HowToHuntLines = ({ lines }: { lines: Segment[][] }) => (
  <>
    {lines.map((line, i) => (
      <div key={i}>
        <SegmentText segments={line} />
      </div>
    ))}
  </>
);

// Collapsible "How to hunt" section that only reveals its own content and pushes
// the surrounding content down (used on the Shards list where cards sit in a grid).
const HowToHuntDropdown = ({ lines }: { lines: Segment[][] }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className="hit-area focus-ring flex cursor-pointer items-center gap-1 rounded-inner text-label uppercase text-fg-meta transition-colors duration-(--duration-hover) hover:text-fg-body"
      >
        <ChevronDown className={cn("size-3 transition-transform duration-(--duration-ink) ease-snappy", open && "rotate-180")} />
        How to hunt
      </button>
      {open && (
        <div className="mt-1">
          <HowToHuntLines lines={lines} />
        </div>
      )}
    </div>
  );
};

interface ShardDescriptionProps {
  record?: ShardDescRecord;
  fallback?: string;
  showHowToHunt?: boolean;
  /** Render "How to hunt" as a collapsible dropdown instead of always-open text. */
  collapsibleHowToHunt?: boolean;
}

export const ShardDescription = ({
  record,
  fallback = "No description available.",
  showHowToHunt = true,
  collapsibleHowToHunt = false,
}: ShardDescriptionProps) => {
  if (!record) return <>{fallback}</>;
  const hasHowToHunt = showHowToHunt && record.how_to_hunt.length > 0;
  return (
    <div>
      <SegmentText segments={stripBuffedBy(record.description)} />
      {hasHowToHunt &&
        (collapsibleHowToHunt ? (
          <HowToHuntDropdown lines={record.how_to_hunt} />
        ) : (
          <div className="mt-2 border-t border-line-strong pt-2">
            <div className="mb-1 text-label uppercase text-fg-meta">How to hunt</div>
            <HowToHuntLines lines={record.how_to_hunt} />
          </div>
        ))}
    </div>
  );
};
