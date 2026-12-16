import { describe, expect, it } from "vitest";
import { DEFAULT_CALCULATION_PARAMS } from "../../constants";
import { buildData } from "../../services/shardData";
import { encodeShare } from "../../share/codec";
import { SHARE_REGISTRY } from "../../share/registry.generated";
import type { ShareInput, ShareInventory, SharePin, ShareSettings } from "../../share/types";
import { loadDefaultRates, loadFusionJson } from "../../test/fixtures";
import type { Shard } from "../../types/types";
import {
  loadShareCode,
  openShare,
  readInlineShare,
  sharedError,
  shareLoadPlan,
  shareRoute,
  shareRouteFrom,
  type SharedSession,
  type InlineShareDocument,
  withoutSourcelessPins,
} from "./sharedSession";

// The shared view's states of the mockup (research/share/mockup/NOTES.md): shared, shared-changed, shared-normal,
// shared-unknown, shared-extras, shared-broken, shared-newer, shared-gone (+ unavailable), on the real fusion data.

const fusion = loadFusionJson();
const data = buildData(fusion, loadDefaultRates(), DEFAULT_CALCULATION_PARAMS);
const shards: Shard[] = Object.values(data.shards);
const byName = new Map(shards.map((s) => [s.name, s]));
const iid = (name: string): string => byName.get(name)!.internal_id;
const idOf = (name: string): string => byName.get(name)!.id;

const DATA_VERSION = "40a6d1";
const OLD_DATA_VERSION = "0c4f1e";
/** 16 Dec 2026, 10:12 UTC. */
const SHARED_AT = Math.floor(Date.UTC(2026, 11, 16, 10, 12) / 60_000);

const IRONMAN: ShareSettings = { hunterFortune: 145, safariFortune: 40, newtLevel: 10, tiamatLevel: 2, crocodileLevel: 10, kuudraTier: "t5" };

/** A real recipe pin: the shard's first recipe in the loaded data, in internal ids. */
const pinOf = (name: string, pick = 0): SharePin => {
  const recipe = data.recipes[idOf(name)][pick];
  const internal = (id: string) => data.shards[id].internal_id;
  return { out: iid(name), recipe: { a: internal(recipe.inputs[0]), b: internal(recipe.inputs[1]), outputQuantity: recipe.outputQuantity === 2 ? 2 : 1 } };
};

const input = (targets: [string, number][], extra: Partial<ShareInput> = {}): ShareInput => ({
  v: 1,
  kind: "calc",
  targets: targets.map(([name, quantity]) => ({ internalId: iid(name), quantity })),
  profile: "ironman",
  instantBuyPrices: false,
  settings: IRONMAN,
  pins: [pinOf("Tiamat")],
  dataVersion: DATA_VERSION,
  sharedAt: SHARED_AT,
  ...extra,
});

const FIVE: [string, number][] = [
  ["Tiamat", 1],
  ["Python", 64],
  ["King Cobra", 16],
  ["Sea Serpent", 8],
  ["Leviathan", 4],
];

/** An inventory of `types` shards (not Tiamat), `attributes` attribute levels and 4 excluded shards. */
const inventoryOf = (types: number, attributes: number): ShareInventory => {
  const others = shards.filter((s) => s.name !== "Tiamat");
  return {
    owned: Object.fromEntries(others.slice(0, types).map((s, i) => [s.internal_id, 1 + (i % 2_000)])),
    disabled: others.slice(0, 4).map((s) => s.internal_id),
    attributes: Object.fromEntries(others.slice(0, attributes).map((s, i) => [s.internal_id, 1 + (i % 60)])),
  };
};

const rates12 = (): Record<string, number> =>
  Object.fromEntries(
    shards
      .filter((s) => s.rate > 0)
      .slice(0, 12)
      .map((s) => [s.internal_id, Math.round(s.rate * 120) / 100]),
  );

const open = (shareInput: ShareInput, options: { shards?: Shard[]; retiredNames?: Record<string, string>; id?: string } = {}): SharedSession => {
  const opened = openShare(encodeShare(shareInput), options.shards ?? shards, data.recipes, DATA_VERSION, options);
  if (!opened.ok) throw new Error(opened.error.reason);
  return opened.session;
};

const notesOf = (session: SharedSession) => session.notes.map((note) => (note.tone === "warn" ? `! ${note.text}` : note.text));

describe("openShare: the mockup's states", () => {
  it("shared: Ironman, same data", () => {
    const session = open(input([["Tiamat", 1]]));
    expect(session.meta).toBe("1x Tiamat · Ironman · shared 16 Dec 2026");
    expect(notesOf(session)).toEqual(["Changes here aren’t saved."]);
    expect(session.state.targets).toEqual([{ shard: idOf("Tiamat"), quantity: 1 }]);
    expect(session.state.form).toMatchObject({ ironManView: true, hunterFortune: 145, safariFortune: 40, newtLevel: 10, kuudraTier: "t5", craftPenalty: 0.8 });
    expect(session.state.pins).toEqual([{ shardId: idOf("Tiamat"), recipe: data.recipes[idOf("Tiamat")][0] }]);
    expect(session.state.pins[0].recipe).toBe(data.recipes[idOf("Tiamat")][0]);
    expect(session).toMatchObject({ id: null, useInventory: false, custom: null, dataChanged: false, inventoryMeta: "Not in this link" });
    expect(session.dropped).toEqual({ newer: 0, named: [], unnamed: 0, pins: 0 });
  });

  it("shared-changed: another data version", () => {
    const session = open(input([["Tiamat", 1]], { dataVersion: OLD_DATA_VERSION }));
    expect(session.dataChanged).toBe(true);
    expect(notesOf(session)).toEqual(["Fusion data or rates changed since this link was made: the numbers are today’s.", "Changes here aren’t saved."]);
  });

  it("shared-normal: today's Bazaar prices; their custom prices when the link has some", () => {
    const normal = input([["Leviathan", 4]], { profile: "normal", settings: { crocodileLevel: 10 }, pins: [] });
    const session = open(normal);
    expect(session.meta).toBe("4x Leviathan · Normal · shared 16 Dec 2026");
    expect(notesOf(session)).toEqual(["Prices are today’s Bazaar prices.", "Changes here aren’t saved."]);
    expect(session.state.form).toMatchObject({ ironManView: false, instantBuyPrices: false, crocodileLevel: 10, craftPenalty: 1000 });

    const prices = { [iid("Grove")]: 1_200, [iid("Verdant")]: 950, [iid("Sea Serpent")]: 48_000 };
    const withPrices = open({ ...normal, instantBuyPrices: true, customPrices: prices });
    expect(notesOf(withPrices)).toEqual(["Prices are today’s Bazaar prices.", "Uses their custom prices (3).", "Changes here aren’t saved."]);
    expect(withPrices.custom).toEqual({ kind: "prices", count: 3 });
    expect(withPrices.state.customPrices).toEqual(
      new Map([
        [idOf("Grove"), 1_200],
        [idOf("Verdant"), 950],
        [idOf("Sea Serpent"), 48_000],
      ]),
    );
    expect(withPrices.state.form.instantBuyPrices).toBe(true);
  });

  describe("shared-unknown: a shard removed from the game (Python), and the pin that used it", () => {
    const withoutPython = shards.filter((s) => s.name !== "Python");
    // A pin whose recipe uses Python, as the mockup's Caiman ← Python + Alligator.
    const pythonPin = Object.entries(data.recipes)
      .flatMap(([out, list]) => list.map((recipe) => ({ out, recipe })))
      // Not Tiamat's (its first pin wins) nor Python's own.
      .find(({ out, recipe }) => out !== idOf("Python") && out !== idOf("Tiamat") && recipe.inputs.includes(idOf("Python")))!;
    const pins: SharePin[] = [
      pinOf("Tiamat"),
      {
        out: data.shards[pythonPin.out].internal_id,
        recipe: {
          a: data.shards[pythonPin.recipe.inputs[0]].internal_id,
          b: data.shards[pythonPin.recipe.inputs[1]].internal_id,
          outputQuantity: pythonPin.recipe.outputQuantity === 2 ? 2 : 1,
        },
      },
    ];
    const link = input(FIVE, { pins });

    it("names the dropped target when the page knows it", () => {
      const session = open(link, { shards: withoutPython, retiredNames: { [iid("Python")]: "Python" } });
      expect(session.meta).toBe("4 shards: 1x Tiamat, 16x King Cobra, 8x Sea Serpent, 4x Leviathan · Ironman · shared 16 Dec 2026");
      expect(notesOf(session)).toEqual([
        "! 64x Python no longer exists and was left out.",
        "! 1 pinned recipe no longer works and was left out.",
        "Changes here aren’t saved.",
      ]);
      expect(session.dropped).toEqual({ newer: 0, named: ["64x Python"], unnamed: 0, pins: 1 });
      expect(session.state.targets.map((t) => t.shard)).toEqual(["Tiamat", "King Cobra", "Sea Serpent", "Leviathan"].map(idOf));
      expect(session.state.pins.map((p) => p.shardId)).toEqual([idOf("Tiamat")]);
    });

    it("counts it otherwise", () => {
      const session = open(link, { shards: withoutPython });
      expect(notesOf(session)).toEqual([
        "! 1 shard in this link no longer exists and was left out.",
        "! 1 pinned recipe no longer works and was left out.",
        "Changes here aren’t saved.",
      ]);
      // A name table that doesn't have it, or has it only on the prototype, names nothing.
      expect(open(link, { shards: withoutPython, retiredNames: { SHARD_OTHER: "Other" } }).dropped.unnamed).toBe(1);
      expect(open(link, { shards: withoutPython, retiredNames: Object.create({ [iid("Python")]: "Python" }) }).dropped.unnamed).toBe(1);
    });

    it("says a shard this build's registry doesn't know is newer (reload), not gone; its pins count with the rest", () => {
      // Encoded by a newer build whose registry has one more shard, decoded by this one.
      const newer = [...SHARE_REGISTRY, "SHARD_FROM_THE_FUTURE"];
      const code = encodeShare(
        {
          ...link,
          targets: [...link.targets, { internalId: "SHARD_FROM_THE_FUTURE", quantity: 3 }],
          // A pin of the newer shard, and one that uses it: both left out by the decoder.
          pins: [
            ...link.pins,
            { out: "SHARD_FROM_THE_FUTURE", recipe: null },
            { out: iid("Leviathan"), recipe: { a: "SHARD_FROM_THE_FUTURE", b: iid("Grove"), outputQuantity: 1 } },
          ],
        },
        newer,
      );
      const opened = openShare(code, withoutPython, data.recipes, DATA_VERSION);
      if (!opened.ok) throw new Error(opened.error.reason);
      expect(opened.session.dropped).toEqual({ newer: 1, named: [], unnamed: 1, pins: 3 });
      expect(notesOf(opened.session)).toEqual([
        "! 1 shard in this link is newer than this version of SkyShards: reload to see it.",
        "! 1 shard in this link no longer exists and was left out.",
        "! 3 pinned recipes no longer work and were left out.",
        "Changes here aren’t saved.",
      ]);
      expect(opened.session.meta.startsWith("4 shards: ")).toBe(true);

      // Only newer shards (this build has every other one): no "no longer exists".
      const onlyNewer = encodeShare(
        {
          ...input([["Tiamat", 1]]),
          targets: [
            { internalId: "SHARD_FROM_THE_FUTURE", quantity: 1 },
            { internalId: "SHARD_FROM_THE_FUTURE_2", quantity: 2 },
            ...input([["Tiamat", 1]]).targets,
          ],
        },
        [...newer, "SHARD_FROM_THE_FUTURE_2"],
      );
      const two = openShare(onlyNewer, shards, data.recipes, DATA_VERSION);
      if (!two.ok) throw new Error(two.error.reason);
      expect(notesOf(two.session)).toEqual([
        "! 2 shards in this link are newer than this version of SkyShards: reload to see them.",
        "Changes here aren’t saved.",
      ]);
      expect(two.session.dropped).toEqual({ newer: 2, named: [], unnamed: 0, pins: 0 });
      expect(two.session.meta).toBe("1x Tiamat · Ironman · shared 16 Dec 2026");
    });

    it("opens a link whose every target is gone, with nothing to calculate", () => {
      const session = open(input([["Python", 64]], { pins: [] }), { shards: withoutPython });
      expect(session.state.targets).toEqual([]);
      expect(session.meta).toBe("Shared calculation · Ironman · shared 16 Dec 2026");
      expect(notesOf(session)).toEqual(["! 1 shard in this link no longer exists and was left out.", "Changes here aren’t saved."]);
    });
  });

  it("shared-extras: their custom rates and inventory, used for the view only", () => {
    const link = input([["Tiamat", 1]], { customRates: rates12(), inventory: inventoryOf(240, 120) });
    const session = open(link);
    expect(notesOf(session)).toEqual([
      "Uses their custom rates (12).",
      "Uses their inventory (240 types) for this view only: it never replaces yours.",
      "Changes here aren’t saved.",
    ]);
    expect(session.custom).toEqual({ kind: "rates", count: 12 });
    expect(session.useInventory).toBe(true);
    expect(session.inventoryMeta).toBe("Theirs · 240 types · 120 attributes");
    expect(session.state.inventory?.owned.size).toBe(240);
    expect(session.state.inventory?.disabled.size).toBe(4);
    expect(Object.keys(session.state.customRates ?? {})).toHaveLength(12);
  });

  it("reads only the overlay its profile uses (Ironman: rates, Normal: prices)", () => {
    const both = { customRates: rates12(), customPrices: { [iid("Grove")]: 1_200 } };
    expect(notesOf(open(input([["Tiamat", 1]], both)))).toEqual(["Uses their custom rates (12).", "Changes here aren’t saved."]);
    expect(notesOf(open(input([["Tiamat", 1]], { ...both, profile: "normal", settings: {} })))).toEqual([
      "Prices are today’s Bazaar prices.",
      "Uses their custom prices (1).",
      "Changes here aren’t saved.",
    ]);
  });

  it("orders every note as the mockup's banner does", () => {
    const withoutPython = shards.filter((s) => s.name !== "Python");
    const link = input(FIVE, {
      dataVersion: OLD_DATA_VERSION,
      pins: [{ out: iid("Tiamat"), recipe: { a: iid("Grove"), b: iid("Grove"), outputQuantity: 2 } }],
      customRates: rates12(),
      inventory: inventoryOf(1, 0),
    });
    const session = open(link, { shards: withoutPython, retiredNames: { [iid("Python")]: "Python" }, id: "k3Xq9TfA2b" });
    expect(session.notes.map((note) => note.key)).toEqual(["data-changed", "dropped-0", "dropped-pins", "custom", "inventory", "not-saved"]);
    expect(notesOf(session)[4]).toBe("Uses their inventory (1 type) for this view only: it never replaces yours.");
    expect(session.inventoryMeta).toBe("Theirs · 1 type");
    expect(session.id).toBe("k3Xq9TfA2b");
  });
});

describe("withoutSourcelessPins: farm / buy pins the link's settings give no direct source (S8 'Infinity')", () => {
  const farm = (name: string): SharePin => ({ out: iid(name), recipe: null });
  /** Ironman with default rates: Caiman and Tiamat are fusion-only (rate 0), Verdant is farmed. */
  const farmable = (shardId: string) => data.shards[shardId].rate > 0;

  it("leaves them out of the view and counts them with the pins that no longer work", () => {
    const session = open(input([["Caiman", 4]], { pins: [farm("Caiman"), pinOf("Tiamat"), farm("Verdant")] }));
    expect(session.state.pins.map((pin) => pin.shardId)).toEqual([idOf("Caiman"), idOf("Tiamat"), idOf("Verdant")]);
    const checked = withoutSourcelessPins(session, farmable);
    // Recipe pins and a farm pin on a farmable shard stay; the one on Caiman (rate 0) goes.
    expect(checked.state.pins.map((pin) => pin.shardId)).toEqual([idOf("Tiamat"), idOf("Verdant")]);
    expect(checked.dropped).toEqual({ ...session.dropped, pins: 1 });
    expect(notesOf(checked)).toEqual(["! 1 pinned recipe no longer works and was left out.", "Changes here aren’t saved."]);
    // The rest of the session is the same.
    expect({ ...checked, state: session.state, dropped: session.dropped, notes: session.notes }).toEqual(session);
  });

  it("adds to the pins the data couldn't resolve, in the note's place", () => {
    const gone: SharePin = { out: iid("Tiamat"), recipe: { a: iid("Grove"), b: iid("Grove"), outputQuantity: 2 } };
    const session = open(input([["Tiamat", 1]], { dataVersion: OLD_DATA_VERSION, pins: [gone, farm("Caiman")], customRates: rates12() }));
    expect(session.dropped.pins).toBe(1);
    const checked = withoutSourcelessPins(session, farmable);
    expect(checked.dropped.pins).toBe(2);
    expect(checked.state.pins).toEqual([]);
    expect(checked.notes.map((note) => note.key)).toEqual(["data-changed", "dropped-pins", "custom", "not-saved"]);
    expect(notesOf(checked)[1]).toBe("! 2 pinned recipes no longer work and were left out.");
  });

  it("is the same session when every pin can apply", () => {
    const session = open(input([["Tiamat", 1]], { pins: [pinOf("Tiamat"), farm("Verdant")] }));
    expect(withoutSourcelessPins(session, farmable)).toBe(session);
  });
});

describe("openShare: links that can't be opened", () => {
  it("shared-broken: a cut-off code", () => {
    expect(openShare("2Tm90LWEtcmVhbC1jb2Rl", shards, data.recipes, DATA_VERSION)).toEqual({
      ok: false,
      error: {
        kind: "broken",
        reason: "malformed",
        title: "This link can’t be opened",
        message: "Part of it is missing: it may have been cut off when it was copied. Ask for the link again.",
        detail: "Share link: incomplete",
        reload: false,
        retry: false,
      },
    });
    const code = encodeShare(input([["Tiamat", 1]]));
    const cut = openShare(code.slice(0, -3), shards, data.recipes, DATA_VERSION);
    expect(cut.ok ? null : cut.error.kind).toBe("broken");
    const empty = openShare("", shards, data.recipes, DATA_VERSION);
    expect(empty.ok ? null : [empty.error.kind, empty.error.detail]).toEqual(["broken", "Share link: empty"]);
  });

  it("shared-newer: an unknown format", () => {
    const code = encodeShare(input([["Tiamat", 1]]));
    expect(openShare(`9${code.slice(1)}`, shards, data.recipes, DATA_VERSION)).toEqual({
      ok: false,
      error: {
        kind: "newer",
        reason: "newer",
        title: "This link is from a newer version of SkyShards",
        message: "Reload the page to update SkyShards, then open the link again.",
        detail: "Share link: newer version",
        reload: true,
        retry: false,
      },
    });
  });

  it("says every decoder reason in words", () => {
    expect(sharedError("too-long")).toMatchObject({ kind: "broken", detail: "Share link: too long" });
    expect(sharedError("bounds")).toMatchObject({ kind: "broken", detail: "Share link: out of range" });
    expect(sharedError("not-found")).toMatchObject({ kind: "gone", title: "This link wasn’t found", detail: "Share link: not found", retry: false });
    expect(sharedError("unavailable")).toMatchObject({ kind: "unavailable", retry: true, reload: false });
  });
});

describe("routes, the inline payload and the load plan", () => {
  const code = encodeShare(input([["Tiamat", 1]]));
  const ID = "k3Xq9TfA2b";

  it("reads /c/<code> and /s/<id> as the Function does", () => {
    expect(shareRouteFrom(`/c/${code}`)).toEqual({ kind: "code", code });
    expect(shareRouteFrom(`/c/${code}/`)).toEqual({ kind: "code", code });
    expect(shareRouteFrom(`/s/${ID}`)).toEqual({ kind: "id", id: ID });
    expect(shareRouteFrom(`/s/${ID}//`)).toEqual({ kind: "id", id: ID });
    expect(shareRouteFrom("/s/short")).toEqual({ kind: "invalid", prefix: "s", value: "short" });
    expect(shareRouteFrom("/c/")).toEqual({ kind: "invalid", prefix: "c", value: "" });
    expect(shareRouteFrom("/c")).toEqual({ kind: "invalid", prefix: "c", value: "" });
    expect(shareRouteFrom("/c/1ab%2Fcd")).toEqual({ kind: "invalid", prefix: "c", value: "1ab/cd" });
    expect(shareRouteFrom("/c/%E0%A4%A")).toEqual({ kind: "invalid", prefix: "c", value: "" });
    for (const other of ["/", "/calc", "/shards/tiamat", "/x/c/abc"]) expect(shareRouteFrom(other)).toBeNull();
    expect(shareRoute("c", code)).toEqual({ kind: "code", code });
    expect(shareRoute("s", undefined)).toEqual({ kind: "invalid", prefix: "s", value: "" });
  });

  const docWith = (text: string | null): InlineShareDocument => ({ getElementById: (id) => (id === "ss-share" ? { textContent: text } : null) });

  it("reads the Function's inline payload, and nothing that doesn't fit", () => {
    expect(readInlineShare(docWith(JSON.stringify({ code })))).toEqual({ code });
    expect(readInlineShare(docWith(JSON.stringify({ code, id: ID })))).toEqual({ code, id: ID });
    // scriptSafeJson escapes <, > and & as \u003c…: still JSON.
    expect(readInlineShare(docWith(`{"code":"${code}","id":"${ID}","x":"\\u003c/script\\u003e"}`))).toEqual({ code, id: ID });
    for (const junk of [null, "", "{", "[]", '"1abc"', JSON.stringify({ code: 5 }), JSON.stringify({ code: "1 2" }), JSON.stringify({ code, id: "nope" })])
      expect(readInlineShare(docWith(junk))).toBeNull();
    expect(readInlineShare({ getElementById: () => null })).toBeNull();
    expect(
      readInlineShare({
        getElementById: () => {
          throw new Error("no DOM");
        },
      }),
    ).toBeNull();
    expect(readInlineShare(null)).toBeNull();
  });

  it("plans: /c/ opens at once; /s/ trusts the inline copy only for its own id", () => {
    expect(shareLoadPlan({ kind: "code", code }, null)).toEqual({ kind: "open", code });
    expect(shareLoadPlan({ kind: "code", code }, { code: "1AAAA" })).toEqual({ kind: "open", code });
    expect(shareLoadPlan({ kind: "id", id: ID }, { code, id: ID })).toEqual({ kind: "open", code, id: ID });
    expect(shareLoadPlan({ kind: "id", id: ID }, { code, id: "zzzzzzzzzz" })).toEqual({ kind: "fetch", id: ID });
    expect(shareLoadPlan({ kind: "id", id: ID }, { code })).toEqual({ kind: "fetch", id: ID });
    expect(shareLoadPlan({ kind: "id", id: ID }, null)).toEqual({ kind: "fetch", id: ID });
    expect(shareLoadPlan({ kind: "invalid", prefix: "s", value: "x" }, null)).toEqual({ kind: "error", error: sharedError("not-found") });
    expect(shareLoadPlan({ kind: "invalid", prefix: "c", value: "" }, null)).toEqual({ kind: "error", error: sharedError("empty") });
    expect(shareLoadPlan({ kind: "invalid", prefix: "c", value: "1ab/cd" }, null)).toEqual({ kind: "error", error: sharedError("malformed") });
  });

  const fetchAnswering = (status: number, body: unknown) => {
    const urls: string[] = [];
    const fetch = (async (url: RequestInfo | URL) => {
      urls.push(String(url));
      return new Response(JSON.stringify(body), { status });
    }) as typeof globalThis.fetch;
    return { fetch, urls };
  };

  it("loads the code: at once, or from the API for /s/ (shared-gone, unavailable)", async () => {
    const none = fetchAnswering(500, {});
    expect(await loadShareCode({ kind: "open", code }, { fetch: none.fetch })).toEqual({ ok: true, code });
    expect(await loadShareCode({ kind: "open", code, id: ID }, { fetch: none.fetch })).toEqual({ ok: true, code, id: ID });
    expect(await loadShareCode({ kind: "error", error: sharedError("empty") }, { fetch: none.fetch })).toEqual({ ok: false, error: sharedError("empty") });
    expect(none.urls).toEqual([]);

    const stored = fetchAnswering(200, { id: ID, code, createdAt: "2026-12-16T16:49:29Z", render: null });
    expect(await loadShareCode({ kind: "fetch", id: ID }, { fetch: stored.fetch, api: "https://api.test" })).toEqual({ ok: true, code, id: ID });
    expect(stored.urls).toEqual([`https://api.test/skyshards/share/${ID}.json`]);

    const gone = await loadShareCode({ kind: "fetch", id: ID }, { fetch: fetchAnswering(404, { detail: "Not found" }).fetch, api: "https://api.test" });
    expect(gone).toEqual({ ok: false, error: sharedError("not-found") });
    expect(gone.ok ? null : [gone.error.title, gone.error.message, gone.error.detail]).toEqual([
      "This link wasn’t found",
      "SkyShards couldn’t find this short link. Ask for the link again.",
      "Share link: not found",
    ]);
    expect(await loadShareCode({ kind: "fetch", id: ID }, { fetch: fetchAnswering(502, {}).fetch, api: "https://api.test" })).toEqual({
      ok: false,
      error: sharedError("unavailable"),
    });
  });
});
