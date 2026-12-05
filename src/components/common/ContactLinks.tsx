import { Fragment, useEffect, useRef, useState } from "react";
import { Check, Copy, Mail } from "lucide-react";
import { DiscordIcon } from "../ui/BrandIcons";
import { copyText } from "../../utilities";

const DISCORD_TAGS = ["campionn", "xkapy"];

/** How long "Copied!" stays, and its fade + slide in and out (ms). */
const SHOWN_MS = 1200;
const FADE_MS = 200;

// "Copied!" drops in from above and leaves downwards. Always mounted, so each phase change is a CSS
// transition (opacity + translate); reduced motion keeps only the fade.
const COPIED_PHASE = {
  idle: "opacity-0 -translate-y-2.5",
  in: "opacity-100 translate-y-0",
  out: "opacity-0 translate-y-2.5",
} as const;

/** A Discord username that copies itself on click and briefly shows "Copied!". */
const CopyableTag = ({ tag }: { tag: string }) => {
  const [phase, setPhase] = useState<keyof typeof COPIED_PHASE>("idle");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const handleCopy = () => {
    void copyText(tag).catch((err) => console.error("Failed to copy:", err));
    timers.current.forEach(clearTimeout);
    setPhase("in");
    timers.current = [setTimeout(() => setPhase("out"), SHOWN_MS), setTimeout(() => setPhase("idle"), SHOWN_MS + FADE_MS)];
  };

  return (
    <div className="relative flex flex-col items-center min-w-[80px]">
      <button
        className="font-mono cursor-pointer text-fuchsia-200 bg-slate-700 rounded-sm px-1 flex items-center gap-1 hover:bg-slate-800 transition"
        onClick={handleCopy}
      >
        {tag}
        <Copy className="w-4 h-4 text-white" />
      </button>
      <span
        role="status"
        className={`absolute left-1/2 -translate-x-1/2 top-full mt-1 text-green-500 text-xs flex items-center gap-1 pointer-events-none transition-[opacity,translate] duration-200 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:translate-y-0 ${COPIED_PHASE[phase]}`}
      >
        {phase !== "idle" && (
          <>
            <Check className="w-3 h-3" /> Copied!
          </>
        )}
      </span>
    </div>
  );
};

/** Email and Discord contacts, shared by the About and Contact pages. */
export const ContactLinks = () => (
  <>
    <div className="mb-4 flex items-center gap-2">
      <Mail className="w-5 h-5 text-white mx-[3.5px]" />
      <a href="mailto:skyshardsdev@gmail.com" className="text-purple-400 underline">
        skyshardsdev@gmail.com
      </a>
    </div>
    <div className="mb-4 flex gap-2 items-center">
      <DiscordIcon className="w-7 h-7" />
      {DISCORD_TAGS.map((tag, i) => (
        <Fragment key={tag}>
          {i > 0 && <span className="font-semibold text-slate-300">or</span>}
          <CopyableTag tag={tag} />
        </Fragment>
      ))}
    </div>
  </>
);
