import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { AlertTriangle, Check, Download } from "lucide-react";
import {
  Bone,
  Callout,
  Checkbox,
  cn,
  DialogFrame,
  Dropdown,
  InfoHint,
  KitButton,
  KitInput,
  KitTooltip,
  MenuItem,
  ModalDialog,
  Spinner,
  surface,
  useToast,
} from "../../components/ui";
import { useMediaQuery } from "../../components/layout/useMediaQuery";
import { useShards } from "../../hooks";
import type { Shard } from "../../types/types";
import { ShardLabel } from "../shard";
import { saveProfileType } from "../../utilities";
import { INVALID_USERNAME } from "./huntingImport";
import { closeHypixelImport, IMPORT_TOAST_ID, type HypixelImportRequest } from "./importHost";
import { DetailToggle, ManualSources, ProblemRow, SourceList } from "./ImportParts";
import { secondsUntil } from "./importSession";
import { formatCount, LEVEL_SHARD_ID, plural, profileOption, ROW_ORDER } from "./importText";
import { orderedRows, rowView, type RowView } from "./importView";
import type { CountsPreviewRow, ImportPreview, PreviewDetail, PreviewRow } from "./preview";
import { useHuntingImport, type HuntingImportSession } from "./useHuntingImport";

// "Import from Hypixel" (IMP-05…10; approved mockup /mockup/import, owner decisions docs/revamp/import-v2.md §6): kit
// ModalDialog align="top" (it grows downward, so nothing jumps between loading, preview and errors) + DialogFrame.
// Toolbar: username + Import, then the profile picker (Hypixel's active profile first). Body: a skeleton at the
// preview's height, the preview (a tick per row and per shard level, current → imported, Sources / Details in place,
// what Hypixel doesn't share, what couldn't be read, ids not recognised yet), or one problem row. Footer: Cancel +
// Apply N changes (the one `go`; Import is primary only until there is a preview). Greenhouse precedent: PlayerImportBox.

/** Seconds left until `at`, counted down every second. */
const useSecondsLeft = (at: number | null): number => {
  const [now, setNow] = useState(() => Date.now());
  const left = secondsUntil(at, now);
  useEffect(() => {
    if (left <= 0) return;
    const t = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(t);
  }, [left, now]);
  return left;
};

/** "→" for the eye, "to" for the ear. */
const Arrow = () => (
  <>
    <span aria-hidden className="px-1 text-fg-meta">
      →
    </span>
    <span className="sr-only"> to </span>
  </>
);

/** A kept edit: "160 kept · Hypixel 153". */
const Kept = ({ from, to }: { from: ReactNode; to: ReactNode }) => (
  <>
    <b className="font-semibold text-fg">{from}</b> kept · Hypixel {to}
  </>
);

/** The value cell. Ticked: "0 → 153" (the import strong). Unticked: muted, no strikethrough; a kept edit reads "160 kept · Hypixel 153". */
const Change = ({ view, on, id }: { view: RowView; on: boolean; id: string }) => {
  if (!view.changed)
    return (
      <span id={id} className="whitespace-nowrap tabular-nums text-fg-meta">
        {view.same}
      </span>
    );
  if (!on && view.edited)
    return (
      <span id={id} className="whitespace-nowrap tabular-nums text-fg-meta">
        <Kept from={view.from} to={view.to} />
      </span>
    );
  return (
    <span id={id} className={cn("whitespace-nowrap tabular-nums", on ? "text-fg-muted" : "text-fg-meta")}>
      {view.from && (
        <>
          {view.from}
          <Arrow />
        </>
      )}
      <span className={cn(on && "font-semibold text-fg")}>{view.to}</span>
    </span>
  );
};

type ShardRecord = Readonly<Record<string, Shard>>;

/** A counts row's top changes (capped attributes first, marked in place). */
const ChangeList = ({ detail, shards }: { detail: PreviewDetail[]; shards: ShardRecord }) => (
  <ul className="grid grid-cols-1 gap-x-6 gap-y-1 @md/list:grid-cols-2">
    {detail.map((item) => (
      // A note ("capped, Hypixel 232") takes the whole width, so the name next to it stays readable.
      <li key={item.id} className={cn("flex min-w-0 items-center justify-between gap-3", item.capped && "@md/list:col-span-2")}>
        <ShardLabel shardId={item.id} shards={shards} size="s" truncate />
        <span className="shrink-0 text-secondary tabular-nums text-fg-body">
          <span className="text-fg-meta">{formatCount(item.from)}</span>
          <Arrow />
          {formatCount(item.to)}
          {item.capped && <span className="text-fg-meta"> · capped, Hypixel {formatCount(item.capped.count)}</span>}
          {item.change === "removed" && <span className="text-warn"> · removed</span>}
        </span>
      </li>
    ))}
  </ul>
);

/** Shard Levels' details: a tick per changed level (one edited since the last import starts off on its own). */
const LevelList = ({ detail, shards, session }: { detail: PreviewDetail[]; shards: ShardRecord; session: HuntingImportSession }) => (
  <ul className="grid grid-cols-1 gap-x-6 gap-y-0.5 @md/list:grid-cols-2">
    {detail.map((level) => {
      const name = <ShardLabel shardId={LEVEL_SHARD_ID.get(level.id) ?? level.id} shards={shards} size="s" truncate interactive={false} />;
      if (!level.changed)
        return (
          <li key={level.id} className="flex min-h-7 min-w-0 items-center gap-2 opacity-70">
            <span aria-hidden className="w-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{name}</span>
            <span className="shrink-0 text-secondary tabular-nums text-fg-meta">{level.to}</span>
          </li>
        );
      const on = session.levelTicked(level.id);
      return (
        <li key={level.id}>
          <label className="flex min-h-7 min-w-0 cursor-pointer items-center gap-2 rounded-control hover:bg-surface-hover/60 pointer-coarse:min-h-11">
            <Checkbox checked={on} onChange={(checked) => session.toggleLevel(level.id, checked)} aria-label={`${level.label} level`} />
            <span className="min-w-0 flex-1">{name}</span>
            <span className={cn("shrink-0 text-secondary tabular-nums", on ? "text-fg-body" : "text-fg-meta")}>
              {!on && level.edited ? (
                <Kept from={level.from} to={level.to} />
              ) : (
                <>
                  <span className="text-fg-meta">{level.from}</span>
                  <Arrow />
                  <span className={cn(on && "font-semibold text-fg")}>{level.to}</span>
                  {level.lowered && <span className="text-warn"> · lower</span>}
                  {!level.lowered && level.to >= 10 && <span className="text-fg-meta"> · max</span>}
                </>
              )}
            </span>
          </label>
        </li>
      );
    })}
  </ul>
);

/** The skeleton at the preview's real height: rows of one and two lines, the manual sources, the meta line. */
const Skeleton = () => (
  <div aria-hidden className="animate-pulse space-y-3 motion-reduce:animate-none">
    <ul className={cn(surface.well, "divide-y divide-line rounded-container")}>
      {[2, 1, 1, 2, 2, 2, 2].map((lines, i) => (
        <li key={i} className={cn("flex items-start gap-2.5 px-2.5 py-2", lines === 2 ? "min-h-13" : "min-h-10")}>
          <Bone className="mt-1 size-3.5" />
          <span className="flex-1 space-y-1.5 pt-1">
            <Bone className="h-3" style={{ width: [84, 108, 148, 92, 76, 70, 88][i] }} />
            {lines === 2 && <Bone className="h-2.5" style={{ width: [160, 0, 0, 210, 230, 190, 150][i] }} />}
          </span>
          <Bone className="mt-1 h-3" style={{ width: 44 + ((i * 23) % 50) }} />
          <span className="w-20 shrink-0" />
        </li>
      ))}
    </ul>
    <Bone className="h-9 w-full rounded-container" />
    <Bone className="h-3 w-72 max-w-full" />
  </div>
);

/** Focus the "Import again" the player is looking at (the topmost open dialog's, else the page's), not <body>. */
const focusImportAgain = () =>
  window.setTimeout(() => {
    const scope = [...document.querySelectorAll<HTMLElement>("dialog[open]")].at(-1) ?? document;
    [...scope.querySelectorAll<HTMLElement>("[data-import-again]")].find((el) => el.offsetParent !== null)?.focus();
  }, 60);

/** Failures worth a "Try again": unreachable, the site's shard data, Hypixel down, the API unavailable. */
const STATUS_RETRY = new Set([0, -1, 502, 503]);

export const ImportDialog = ({ request }: { request: HypixelImportRequest }) => {
  const session = useHuntingImport(request);
  const { preview, loading, error, profiles, response, dismissError } = session;
  const titleId = useId();
  const invalidId = useId();
  const listId = useId();
  const phone = useMediaQuery("(max-width: 639px)");
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const { shards: shardList } = useShards();
  const shards = useMemo<ShardRecord>(() => Object.fromEntries(shardList.map((s) => [s.id, s])), [shardList]);

  const [invalid, setInvalid] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggleOpen = (key: string) =>
    setOpen((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // The rate limit: Import counts down (aria-disabled, so it keeps focus); at 0 the row goes and one polite line says so.
  const left = useSecondsLeft(session.retryAt);
  const limited = left > 0;
  const [limitOver, setLimitOver] = useState(false);
  const rateLimitEnded = error?.status === 429 && session.retryAt !== null && !limited;
  useEffect(() => {
    if (!rateLimitEnded) return;
    dismissError();
    setLimitOver(true);
  }, [rateLimitEnded, dismissError]);

  const switching = loading && preview !== null;
  const firstLoad = loading && preview === null;
  const showError = error !== null && !loading && !rateLimitEnded;
  const hasPreview = preview !== null && !firstLoad && !showError;

  // Focus: an invalid name goes back to the field; so does focus that a control took with it (Try again, a closed menu).
  useEffect(() => {
    if (invalid || document.activeElement === document.body) inputRef.current?.focus({ preventScroll: true });
  }, [invalid, error, loading]);

  const submit = () => {
    if (limited || loading || !session.username.trim()) return;
    if (!session.canImport) return setInvalid(true);
    setInvalid(false);
    setLimitOver(false);
    session.load();
  };

  const rows = useMemo(() => (preview ? orderedRows(preview.rows, ROW_ORDER) : []), [preview]);
  const changes = rows.filter((row) => row.changed).length;
  const news = rows.filter((row) => row.changed && row.defaultTicked).length;
  const count = session.tickedChanges;

  const apply = () => {
    if (!preview) return;
    // An applied Profile type row is the player's profile choice too (skyshards_profile_type, like the chip's switch).
    const profileRow = preview.rows.find((row) => row.key === "ironman");
    const profileType = profileRow?.kind === "form" && profileRow.changed && session.ticked.has("ironman") ? profileRow.patch.ironManView : undefined;
    // The guarded Undo, already kept as the last import's: the toast's Undo and the summary's "Undo import" are the same.
    const undo = session.apply();
    if (undo && profileType !== undefined) saveProfileType(profileType ? "ironman" : "normal");
    if (!undo) return;
    closeHypixelImport();
    toast({
      id: IMPORT_TOAST_ID,
      title: `Imported ${preview.username} · ${preview.profileName}`,
      description: `${plural(count, "change")} applied`,
      variant: "success",
      action: { label: "Undo", onClick: undo },
    });
    focusImportAgain();
  };

  // Said once, politely, from a region that is always mounted (errors are alerts of their own).
  const announcement = firstLoad
    ? `Importing ${session.username.trim()}…`
    : switching
      ? "Loading the profile…"
      : hasPreview && preview
        ? changes === 0
          ? `Everything already matches ${preview.profileName}`
          : `${plural(changes, "change")} found for ${preview.profileName}`
        : limitOver
          ? "You can import again now."
          : "";

  // While a profile loads the picker stays focusable (aria-disabled) but does nothing.
  const pickerRef = useRef<HTMLSpanElement>(null);
  const blockWhileBusy = (e: MouseEvent | KeyboardEvent) => {
    if (!loading) return;
    if ("key" in e && !["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    const button = pickerRef.current?.querySelector("button");
    if (loading) button?.setAttribute("aria-disabled", "true");
    else button?.removeAttribute("aria-disabled");
  });

  const shownProfile = profiles.find((p) => p.profileId === response?.profileId);
  const pickerText = shownProfile ? profileOption(shownProfile) : (preview?.profileName ?? "");

  const toolbar = (
    <>
      <form
        className="flex min-w-0 gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <KitInput
          ref={inputRef}
          value={session.username}
          onChange={(e) => {
            session.setUsername(e.target.value);
            setInvalid(false);
          }}
          placeholder="Minecraft username"
          aria-label="Minecraft username"
          aria-describedby={invalid ? invalidId : undefined}
          invalid={invalid}
          autoComplete="off"
          spellCheck={false}
          maxLength={25}
          data-autofocus={!request.autoStart || !session.username ? true : undefined}
          className="min-w-0 flex-1 pointer-coarse:h-11"
        />
        <KitButton
          type="submit"
          variant={hasPreview ? "neutral" : "primary"}
          size="md"
          loading={firstLoad}
          aria-disabled={limited || undefined}
          aria-label={firstLoad ? "Importing…" : limited ? `Import, available in ${left} seconds` : undefined}
          disabled={!session.username.trim()}
          className={cn("pointer-coarse:h-11", limited && "cursor-not-allowed opacity-40")}
        >
          <Download /> Import
          {/* The rate limit's seconds, shown once (the problem row says why). */}
          {limited && <span className="tabular-nums">· {left} s</span>}
        </KitButton>
      </form>
      {invalid && (
        <p id={invalidId} role="alert" className="-mt-1.5 text-secondary text-problem">
          {INVALID_USERNAME}
        </p>
      )}
      {firstLoad && (
        // The picker's row as a placeholder: the preview arrives without moving anything.
        <div aria-hidden className="flex animate-pulse items-center gap-2 motion-reduce:animate-none">
          <Bone className="h-3 w-10" />
          <Bone className="h-8 flex-1 rounded-control pointer-coarse:h-11" />
        </div>
      )}
      {preview && profiles.length > 1 && !firstLoad && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-secondary text-fg-muted">Profile</span>
          <span ref={pickerRef} className="flex min-w-56 flex-1" onClickCapture={blockWhileBusy} onKeyDownCapture={blockWhileBusy}>
            <Dropdown
              label={`SkyBlock profile: ${pickerText}`}
              look="field"
              width={280}
              className={cn("h-8 w-full justify-between pl-2.5 font-normal pointer-coarse:h-11", switching && "cursor-progress opacity-70")}
              button={<span className="truncate">{pickerText}</span>}
            >
              {(close) =>
                profiles.map((p) => (
                  <MenuItem
                    key={p.profileId}
                    checked={p.profileId === response?.profileId}
                    onSelect={() => {
                      close();
                      if (p.profileId !== response?.profileId) session.selectProfile(p.profileId);
                    }}
                  >
                    {profileOption(p)}
                  </MenuItem>
                ))
              }
            </Dropdown>
          </span>
          {switching && (
            <span className="flex items-center gap-1.5 text-secondary text-fg-meta">
              <Spinner className="size-3.5 text-go-fg" /> Loading…
            </span>
          )}
        </div>
      )}
    </>
  );

  const detailOf = (row: PreviewRow, view: RowView): ReactNode => {
    if (!view.detail || !preview) return null;
    if (view.detail.kind === "sources") {
      const lines = Object.entries(preview.breakdown[view.detail.stat ?? ""] ?? {});
      const mine = new Set(session.manual.map((s) => s.label));
      const total = lines.reduce((sum, [, value]) => sum + value, 0);
      return lines.length ? <SourceList lines={lines} total={total} mine={mine} /> : <p className="text-secondary text-fg-meta">No sources on this profile.</p>;
    }
    if (view.detail.kind === "levels") return <LevelList detail={row.detail} shards={shards} session={session} />;
    const counts = row as CountsPreviewRow;
    return (
      <>
        {counts.kind === "inventory" && (
          <p className="mb-1.5 text-meta text-fg-meta">
            {plural(counts.diff.totalAfter, "shard")} in {plural(counts.diff.typesAfter, "type")}. Counts your Hunting Box; shards held as items aren&apos;t
            read yet.
          </p>
        )}
        <ChangeList detail={counts.detail} shards={shards} />
        {counts.more > 0 && <p className="mt-1.5 text-meta text-fg-meta">+{formatCount(counts.more)} more changes</p>}
      </>
    );
  };

  const body = (() => {
    if (firstLoad) return <Skeleton />;
    if (showError && error) {
      const retry = STATUS_RETRY.has(error.status);
      return (
        <ProblemRow
          action={
            retry ? (
              <KitButton
                size="md"
                onClick={() => {
                  inputRef.current?.focus({ preventScroll: true });
                  submit();
                }}
              >
                Try again
              </KitButton>
            ) : undefined
          }
        >
          {/* A counted-down rate limit: the seconds are on the Import button (shown once). */}
          {error.status === 429 && session.retryAt !== null ? "Too many imports right now." : error.message}
        </ProblemRow>
      );
    }
    if (!hasPreview || !preview)
      return (
        <div className="rounded-control border border-dashed border-line-strong px-4 py-8 text-center">
          <p className="text-body text-fg-body">Nothing imported yet</p>
          <p className="mt-1 text-secondary text-fg-muted">Enter your Minecraft username above.</p>
        </div>
      );
    return (
      // relative: the sr-only "to"s are positioned inside the scrolling body, not the dialog (else they add to its scroll height).
      <div
        aria-busy={switching || undefined}
        className={cn("relative space-y-3 transition-opacity duration-(--duration-hover)", switching && "pointer-events-none opacity-70")}
      >
        {news === 0 && (
          <p className="flex items-center gap-2 text-body text-fg-body">
            <Check aria-hidden className="size-4 shrink-0 text-gain" />
            {changes === 0 ? `Everything already matches ${preview.profileName}` : `Nothing new from ${preview.profileName} since your last import`}
          </p>
        )}
        {preview.missing.length > 0 && (
          <Callout
            tone="warn"
            headingLevel={3}
            title="Couldn't be read"
            hintTitle="Couldn't be read"
            hint="Hypixel didn't send these for this profile; everything else below still imports. Where a line names an API setting, turn it on in game (SkyBlock Settings → API Settings) and import again."
            meta={
              <span className="block space-y-0.5">
                {preview.missing.map((line) => (
                  <span key={line} className="block">
                    {line}
                  </span>
                ))}
              </span>
            }
          />
        )}
        <PreviewRows preview={preview} rows={rows} session={session} open={open} toggleOpen={toggleOpen} detailOf={detailOf} listId={listId} />
        <ManualSources
          sources={session.manual}
          choices={session.choices}
          onChange={session.setChoice}
          open={open.has("manual")}
          onToggle={() => toggleOpen("manual")}
        />
        <NotRecognised preview={preview} />
      </div>
    );
  })();

  const applyButton = (
    <KitButton variant="primary" size="md" disabled={switching || count === 0} onClick={apply} className="pointer-coarse:h-11">
      {count === 0 ? "Nothing to apply" : `Apply ${plural(count, "change")}`}
    </KitButton>
  );
  const footer = firstLoad ? (
    // Placeholders where Cancel and Apply will be: the footer is there from the start.
    <span aria-hidden className="flex animate-pulse gap-2 motion-reduce:animate-none">
      <Bone className="h-8 w-16 rounded-control" />
      <Bone className="h-8 w-32 rounded-control" />
    </span>
  ) : hasPreview ? (
    <>
      <KitButton variant="ghost" size="md" onClick={closeHypixelImport} className="pointer-coarse:h-11">
        Cancel
      </KitButton>
      {count === 0 && changes > 0 ? (
        <KitTooltip label="Apply" hint="Tick a change to apply it">
          {applyButton}
        </KitTooltip>
      ) : (
        applyButton
      )}
    </>
  ) : undefined;

  return (
    <ModalDialog labelledBy={titleId} onClose={closeHypixelImport} maxWidth="max-w-xl" align="top">
      <DialogFrame
        id={titleId}
        title="Import from Hypixel"
        hint={
          <InfoHint title="Import from Hypixel" label="About Import from Hypixel" width={300} guide="import">
            Reads your SkyBlock profile from Hypixel&apos;s public API through api.skyshards.com: your stats, shard levels, attributes and owned shards. Nothing
            changes until you press Apply, and every field stays editable afterwards.
          </InfoHint>
        }
        onClose={closeHypixelImport}
        // The polite live region, always mounted, in the header (it doesn't scroll).
        actions={
          <span aria-live="polite" className="sr-only">
            {announcement}
          </span>
        }
        // Phones: the username, Import and profile scroll with the preview (a fixed band would leave about half the screen).
        toolbar={phone ? undefined : toolbar}
        footer={footer}
      >
        {phone && <div className="space-y-3 border-b border-line pb-4">{toolbar}</div>}
        {body}
      </DialogFrame>
    </ModalDialog>
  );
};

const PreviewRows = ({
  preview,
  rows,
  session,
  open,
  toggleOpen,
  detailOf,
  listId,
}: {
  preview: ImportPreview;
  rows: PreviewRow[];
  session: HuntingImportSession;
  open: ReadonlySet<string>;
  toggleOpen: (key: string) => void;
  detailOf: (row: PreviewRow, view: RowView) => ReactNode;
  listId: string;
}) => (
  <ul aria-label="What the import changes" className={cn(surface.well, "@container/list divide-y divide-line rounded-container")}>
    {rows.map((row) => {
      const view = rowView(row, preview, session.tickedLevels.size);
      const state = session.rowState(row.key);
      const on = row.changed && state !== "off";
      const isOpen = !!view.detail && open.has(row.key);
      const panelId = `${listId}-${row.key}`;
      const valueId = `${listId}-${row.key}-value`;
      const subId = `${listId}-${row.key}-sub`;
      const hasSub = row.changed && (!!view.reason || view.sub.length > 0 || !!view.warn);
      const text = (
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className={cn(row.changed ? (on ? "text-fg-body" : "text-fg-muted") : "text-fg-meta")}>{view.label}</span>
            <span className="ml-auto text-body">
              <Change view={view} on={on} id={valueId} />
            </span>
          </span>
          {hasSub && (
            <span id={subId} className="block text-meta text-fg-meta">
              {view.reason && <span className="block text-fg-muted">{view.reason}</span>}
              {view.sub.length > 0 && (
                <span className="block">
                  {view.sub.map((part, i) => (
                    <span key={part.text}>
                      {i > 0 && " · "}
                      <span className={cn(part.warn && "text-warn")}>{part.text}</span>
                    </span>
                  ))}
                </span>
              )}
              {view.warn && (
                <span className="mt-0.5 flex items-center gap-1 text-warn">
                  <AlertTriangle aria-hidden className="size-3 shrink-0" />
                  {view.warn}
                </span>
              )}
            </span>
          )}
        </span>
      );
      return (
        <li key={row.key} data-row={row.key}>
          <div className="flex min-w-0 items-start gap-1 pr-1.5">
            {row.changed ? (
              <label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-control py-2 pl-2.5 text-body transition-colors duration-(--duration-hover) hover:bg-surface-hover/60 pointer-coarse:min-h-11">
                <span className="grid h-5 shrink-0 place-items-center">
                  <Checkbox
                    checked={state === "on"}
                    mixed={state === "mixed"}
                    onChange={(checked) => session.toggle(row.key, checked)}
                    aria-label={view.label}
                    aria-describedby={hasSub ? `${valueId} ${subId}` : valueId}
                  />
                </span>
                {text}
              </label>
            ) : (
              <div className="flex min-h-10 min-w-0 flex-1 items-start gap-2.5 py-2 pl-2.5 text-body">
                {/* No tick: nothing to apply. The same width keeps the labels in one column. */}
                <span aria-hidden className="h-5 w-3.5 shrink-0" />
                {text}
              </div>
            )}
            {view.detail ? (
              <span className="mt-1.5 shrink-0">
                <DetailToggle open={isOpen} onToggle={() => toggleOpen(row.key)} label={view.detail.label} row={view.label} controls={panelId} />
              </span>
            ) : (
              <span aria-hidden className="w-20 shrink-0 @max-sm/list:w-7" />
            )}
          </div>
          {isOpen && (
            <div id={panelId} className="mr-2.5 mb-2.5 ml-8 border-t border-line pt-2">
              {detailOf(row, view)}
            </div>
          )}
        </li>
      );
    })}
  </ul>
);

const UNKNOWN_SHOWN = 10;

/** One meta line under the list; the ids behind its "?" (the first 10, then "+N more"). */
const NotRecognised = ({ preview }: { preview: ImportPreview }) => {
  const { shards, attributes } = preview.unknown;
  if (shards.length === 0 && attributes.length === 0) return null;
  const ids = [...shards, ...attributes.map((a) => `${a} (attribute)`)];
  const what = [shards.length > 0 && plural(shards.length, "shard type"), attributes.length > 0 && plural(attributes.length, "attribute")]
    .filter(Boolean)
    .join(" and ");
  return (
    <p className="flex items-center gap-1 px-0.5 text-meta text-fg-meta">
      Not recognised yet: {what}, imported after the site&apos;s next data update.
      <InfoHint title="Not recognised yet" label="Which ids aren't recognised yet" width={300}>
        <span className="block">
          Hypixel has these, SkyShards&apos; shard data doesn&apos;t yet. Nothing is lost: the next import after the data update brings them in.
        </span>
        <span className="block font-mono break-all text-fg-body">
          {ids.slice(0, UNKNOWN_SHOWN).map((id) => (
            <span key={id} className="block">
              {id}
            </span>
          ))}
        </span>
        {ids.length > UNKNOWN_SHOWN && <span className="block">+{ids.length - UNKNOWN_SHOWN} more</span>}
      </InfoHint>
    </p>
  );
};
