// The share renderer as the API runs it: built by scripts/build-share-render.mjs into tmp/share-render-test, then driven
// in-process (createRenderer, with a fake network) and as the real bundle (spawned: hello line, ids, order, every kind).
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { deflateRaw } from "pako";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeShare } from "./codec";
import { validateComponentEmbed } from "./componentEmbed";
import { CARD_SIZE, OG_SIZE } from "./image";
import { SHARE_REGISTRY } from "./registry.generated";
import { createRenderer, parseMeta, type Renderer } from "./render-entry";
import type { ShareInput } from "./types";

const OUT = resolve("tmp/share-render-test");
const SHARED_AT = Date.UTC(2026, 11, 16, 16, 0) / 60_000;

const input = (overrides: Partial<ShareInput> = {}): ShareInput => ({
  v: 1,
  kind: "calc",
  targets: [{ internalId: "SHARD_TIAMAT", quantity: 1 }],
  profile: "ironman",
  instantBuyPrices: false,
  settings: { hunterFortune: 153, tiamatLevel: 10, kuudraTier: "t5" },
  pins: [],
  dataVersion: "a1b2c3",
  sharedAt: SHARED_AT,
  ...overrides,
});

const ONE = encodeShare(input());
const FIVE = encodeShare(input({ targets: SHARE_REGISTRY.slice(10, 15).map((internalId, i) => ({ internalId, quantity: i + 1 })) }));
const FORTY_FOUR = encodeShare(input({ targets: SHARE_REGISTRY.slice(100, 144).map((internalId) => ({ internalId, quantity: 2 })) }));

const pngSize = (base64: string) => {
  const png = Buffer.from(base64, "base64");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
};

beforeAll(() => {
  execFileSync(process.execPath, ["scripts/build-share-render.mjs", "--out", OUT], { stdio: "pipe" });
}, 60_000);

describe("the build", () => {
  it("writes the bundle, its version, the meta with the registry, fonts and icons by internal id", () => {
    const version = readFileSync(join(OUT, "RENDER_VERSION"), "utf8").trim();
    expect(version).toMatch(/^[0-9a-f]{16}$/);
    expect(readFileSync(join(OUT, "skyshards-render.mjs"), "utf8")).toContain(version);
    const meta = parseMeta(JSON.parse(readFileSync(join(OUT, "share-meta.json"), "utf8")));
    expect(meta?.shards.SHARD_TIAMAT).toEqual(["L6", "Tiamat", "legendary", "tiamat"]);
    expect(meta?.registry).toEqual(SHARE_REGISTRY);
    expect(readFileSync(join(OUT, "icons", "SHARD_TIAMAT.png")).equals(readFileSync("public/shardIcons/L6.png"))).toBe(true);
    expect(readFileSync(join(OUT, "fonts", "inter-latin.woff2")).length).toBeGreaterThan(10_000);
    expect(JSON.parse(readFileSync(join(OUT, "package.json"), "utf8")).dependencies).toHaveProperty("@napi-rs/canvas");
  });

  it("gives the same version for the same sources", () => {
    const before = readFileSync(join(OUT, "RENDER_VERSION"), "utf8");
    execFileSync(process.execPath, ["scripts/build-share-render.mjs", "--out", OUT], { stdio: "pipe" });
    expect(readFileSync(join(OUT, "RENDER_VERSION"), "utf8")).toBe(before);
  }, 60_000);
});

describe("createRenderer (in process)", () => {
  let renderer: Renderer;
  beforeAll(async () => {
    renderer = await createRenderer({ assets: OUT, offline: true });
  });
  afterAll(() => renderer.close());

  it("validates: the canonical code, the data version, the decoder's reason", async () => {
    expect(await renderer.handle({ kind: "validate", code: ONE })).toEqual({ ok: true, canonical: ONE, dataVersion: "a1b2c3" });
    // The same share deflated (longer, so never written) has the raw code as its canonical form.
    const raw = Buffer.from(ONE.slice(1), "base64url");
    const deflated = `2${Buffer.from(deflateRaw(raw)).toString("base64url")}`;
    expect(await renderer.handle({ kind: "validate", code: ` ${deflated} ` })).toEqual({ ok: true, canonical: ONE, dataVersion: "a1b2c3" });
    expect(await renderer.handle({ kind: "validate", code: "9abc" })).toEqual({ ok: false, invalid: "newer" });
    expect(await renderer.handle({ kind: "validate", code: "1!" })).toEqual({ ok: false, invalid: "malformed" });
    expect(await renderer.handle({ kind: "validate" })).toEqual({ ok: false, invalid: "empty" });
    expect(await renderer.handle({ kind: "card", code: "" })).toEqual({ ok: false, invalid: "empty" });
    expect(await renderer.handle({ kind: "what" })).toEqual({ ok: false, invalid: "unknown kind what" });
  });

  it("describes with the given url and images", async () => {
    const url = "https://skyshards.com/s/Ab3dE6fG9h";
    const images = {
      card: "https://api.skyshards.com/skyshards/share/Ab3dE6fG9h.png?v=1",
      og: "https://api.skyshards.com/skyshards/share/Ab3dE6fG9h/og.png?v=1",
    };
    const reply = (await renderer.handle({ kind: "describe", code: ONE, url, images })) as { ok: true; component: unknown; og: Record<string, unknown> };
    expect(reply.ok).toBe(true);
    expect(validateComponentEmbed({ component: reply.component })).toEqual([]);
    expect(JSON.stringify(reply.component)).toContain(`[1x Tiamat](${url})`);
    // One target: no picture in the card (it would repeat the text); the OG fallback keeps it.
    expect(JSON.stringify(reply.component)).not.toContain(images.card);
    const several = (await renderer.handle({ kind: "describe", code: FIVE, url, images })) as { ok: true; component: unknown };
    expect(JSON.stringify(several.component)).toContain(images.card);
    expect(reply.og).toMatchObject({ title: "1x Tiamat | SkyShards", url, image: images.og, twitterCard: "summary_large_image" });
    const plain = (await renderer.handle({ kind: "describe", code: ONE })) as unknown as { og: Record<string, unknown> };
    expect(plain.og).toMatchObject({ url: `https://skyshards.com/c/${ONE}`, image: "https://skyshards.com/shardIcons/L6.png", twitterCard: "summary" });
  });

  it("renders 1-, 5- and 44-target cards and OG images, the same bytes every time", async () => {
    for (const code of [ONE, FIVE, FORTY_FOUR]) {
      for (const kind of ["card", "og"] as const) {
        const reply = (await renderer.handle({ kind, code })) as { ok: true; png: string; ms: number };
        expect(reply.ok).toBe(true);
        expect(pngSize(reply.png)).toEqual(kind === "og" ? OG_SIZE : CARD_SIZE);
        expect(typeof reply.ms).toBe("number");
        const again = (await renderer.handle({ kind, code })) as unknown as { png: string };
        expect(again.png).toBe(reply.png);
      }
    }
  });
});

describe("shards added after the bundle was built", () => {
  const newer = [...SHARE_REGISTRY, "SHARD_NEW_ONE"];
  const code = encodeShare(
    input({
      targets: [
        { internalId: "SHARD_NEW_ONE", quantity: 3 },
        { internalId: "SHARD_TIAMAT", quantity: 1 },
      ],
    }),
    newer,
  );

  it("keep their code, then get their name and icon from the site", async () => {
    const bundledMeta = JSON.parse(readFileSync(join(OUT, "share-meta.json"), "utf8"));
    // The site renumbered Tiamat (L6 → L99) and added a shard.
    const siteMeta = {
      ...bundledMeta,
      registry: newer,
      shards: { ...bundledMeta.shards, SHARD_TIAMAT: ["L99", "Tiamat", "legendary", "tiamat"], SHARD_NEW_ONE: ["C999", "New One", "common", "new-one"] },
    };
    const asked: string[] = [];
    const fakeFetch = (async (url: string) => {
      asked.push(url);
      if (url.endsWith("/share-meta.json")) return new Response(JSON.stringify(siteMeta));
      if (url.endsWith("/shardIcons/C999.png")) return new Response(readFileSync("public/shardIcons/C1.png"));
      return new Response("", { status: 404 });
    }) as typeof fetch;
    const renderer = await createRenderer({ assets: OUT, fetch: fakeFetch });
    try {
      // Unknown to the bundle: the code is kept as given (re-encoding would drop the shard), the meta is fetched.
      expect(await renderer.handle({ kind: "validate", code })).toEqual({ ok: true, canonical: code, dataVersion: "a1b2c3" });
      await new Promise((done) => setTimeout(done, 50));
      expect(asked).toEqual(["https://skyshards.com/share-meta.json"]);
      expect(await renderer.handle({ kind: "validate", code })).toEqual({ ok: true, canonical: code, dataVersion: "a1b2c3" });
      const described = JSON.stringify(await renderer.handle({ kind: "describe", code }));
      expect(described).toContain("2 shards: 3x New One, 1x Tiamat");
      const card = (await renderer.handle({ kind: "card", code })) as { ok: boolean };
      expect(card.ok).toBe(true);
      // The new icon came from the site; Tiamat's from the bundle by internal id, despite its new display id.
      expect(asked).toEqual(["https://skyshards.com/share-meta.json", "https://skyshards.com/shardIcons/C999.png"]);
    } finally {
      renderer.close();
    }
  });

  it("fail soft offline: counted, not named", async () => {
    const renderer = await createRenderer({ assets: OUT, offline: true });
    try {
      expect(JSON.stringify(await renderer.handle({ kind: "describe", code }))).toContain("2 shards: 1x Tiamat +1 more");
      expect(await renderer.handle({ kind: "card", code })).toMatchObject({ ok: true });
    } finally {
      renderer.close();
    }
  });
});

describe("the bundle (spawned as the API runs it)", () => {
  it("says it's ready, then answers every request in order with its id", async () => {
    const child = spawn(process.execPath, [join(OUT, "skyshards-render.mjs"), "--assets", OUT, "--offline"], { cwd: OUT, stdio: ["pipe", "pipe", "ignore"] });
    const lines: string[] = [];
    let buffer = "";
    const want = 8;
    const done = new Promise<void>((resolveDone, reject) => {
      child.stdout.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          lines.push(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
        }
        if (lines.length >= want) resolveDone();
      });
      child.on("error", reject);
      child.on("exit", () => (lines.length >= want ? resolveDone() : reject(new Error(`exited after ${lines.length} lines`))));
    });
    const requests = [
      { id: 1, kind: "ping" },
      { id: 2, kind: "validate", code: FIVE },
      { id: 3, kind: "validate", code: "1" },
      { id: 4, kind: "describe", code: FIVE, url: `https://skyshards.com/c/${FIVE}` },
      { id: 5, kind: "card", code: FORTY_FOUR },
      { id: 6, kind: "og", code: ONE },
    ];
    child.stdin.write(requests.map((r) => JSON.stringify(r)).join("\n") + "\nnot json\n");
    child.stdin.end();
    await done;
    const [hello, ...replies] = lines.map((line) => JSON.parse(line));
    const version = readFileSync(join(OUT, "RENDER_VERSION"), "utf8").trim();
    expect(hello).toEqual({ ready: true, version });
    expect(replies.map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 6, null]);
    expect(replies[0]).toEqual({ id: 1, ok: true, version });
    expect(replies[1]).toEqual({ id: 2, ok: true, canonical: FIVE, dataVersion: "a1b2c3" });
    expect(replies[2]).toEqual({ id: 3, ok: false, invalid: "malformed" });
    expect(validateComponentEmbed({ component: replies[3].component })).toEqual([]);
    expect(pngSize(replies[4].png)).toEqual(CARD_SIZE);
    expect(pngSize(replies[5].png)).toEqual(OG_SIZE);
    expect(replies[6]).toMatchObject({ id: null, ok: false });
  }, 30_000);

  it("says it isn't ready when its assets are missing", () => {
    const run = spawnSync(process.execPath, [join(OUT, "skyshards-render.mjs"), "--assets", join(OUT, "nope"), "--offline"], { input: "", encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(JSON.parse(run.stdout.split("\n")[0])).toMatchObject({ ready: false, error: expect.stringMatching(/share-meta|ENOENT/) });
  });
});
