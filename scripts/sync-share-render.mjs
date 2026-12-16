// Copies the built SkyShards share renderer (tmp/share-render/, from `pnpm build:share`) into the sibling SkyShards-API
// checkout at tools/skyshards-render/, replacing what was there (its node_modules and package-lock.json are kept: the
// API installs @napi-rs/canvas there with npm).
//
// Usage: pnpm build:share && pnpm sync:share [--from <dir>] [--to <dir>]

import { cpSync, existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? resolve(process.argv[i + 1]) : fallback;
};
const source = arg("--from", resolve(repoRoot, "tmp/share-render"));
const apiRoot = resolve(repoRoot, "../SkyShards-API");
const target = arg("--to", resolve(apiRoot, "tools/skyshards-render"));

if (!existsSync(resolve(source, "skyshards-render.mjs"))) {
  console.error(`sync-share-render: ${source} has no skyshards-render.mjs; run \`pnpm build:share\` first.`);
  process.exit(1);
}
if (!existsSync(dirname(target))) {
  console.error(`sync-share-render: ${dirname(target)} not found (the SkyShards-API checkout next to this repo).`);
  process.exit(1);
}
const keep = new Set(["node_modules", "package-lock.json"]);
if (existsSync(target)) for (const file of readdirSync(target)) if (!keep.has(file)) rmSync(resolve(target, file), { recursive: true, force: true });
cpSync(source, target, { recursive: true });
console.log(`sync-share-render: -> ${target} (render ${readFileSync(resolve(source, "RENDER_VERSION"), "utf8").trim()})`);
