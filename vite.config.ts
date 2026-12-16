import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { isAbsolute, relative, resolve } from "path";
import { parseMarkdown } from "./src/content/markdown";
import { SITE_ROUTES, SITE_URL, buildRedirects } from "./src/seo/routes";
import { pageBodies } from "./src/seo/pageBodies";
import { SHARE_META_FILE, readShareDataVersion, shareMetaStandIn } from "./src/seo/shareBuild";
import { shardPageMetas } from "./src/seo/shardPages";
import { buildNotFoundPage, buildRoutePages, buildShardPages, buildSitemap, contentPages } from "./src/seo/staticPages";

// Cloudflare Pages serves /x from dist/x.html with a 200 and falls back to dist/404.html
// (with a 404 status) for anything else. So every route gets its own HTML file; otherwise
// Search Console reports 404s and Analytics records every deep link as the home page.
// Writes dist/<route>.html, dist/shards/<slug>.html (one per shard), dist/404.html (noindex app
// shell), dist/_redirects (old URLs) and dist/sitemap.xml, from src/seo/routes.ts and shardPages.ts.
// The shard pages, /shards and /recipes get their own <noscript> text (src/seo/pageBodies.ts); /guide, /about and
// /privacy-policy theirs from src/content/*.md, and privacy.md also gives dist/client-privacy-policy.html.
// Share links (S8): dist/share-meta.json, the shard table the Pages Function (functions/) reads instead of fusion-data.
const staticPagesPlugin = (dataVersion: string) => ({
  name: "static-pages",
  apply: "build" as const,
  // writeBundle runs only after a successful write, so a failed build keeps its own error.
  writeBundle(options: { dir?: string }) {
    const dist = options.dir ?? resolve(__dirname, "dist");
    const template = readFileSync(resolve(dist, "index.html"), "utf-8");
    // Written from the same data files the app ships.
    const readJson = (file: string) => JSON.parse(readFileSync(resolve(__dirname, file), "utf-8"));
    const data = { fusion: readJson("public/fusion-data.json"), rates: readJson("public/rates.json"), descriptions: readJson("src/desc.json") };
    // The Markdown content pages that exist (a missing one keeps index.html's noscript).
    const readSource = (file: string) => (existsSync(resolve(__dirname, file)) ? readFileSync(resolve(__dirname, file), "utf-8") : undefined);
    const content = contentPages(readSource);
    const bodies = new Map([...pageBodies(data), ...content.bodies]);
    // Pages written from src/content win over the route's app shell and over public/; any other hand-written page in
    // public/ wins over the generated one.
    const contentFiles = new Set(content.files.map((page) => page.file));
    const pages = buildRoutePages(template, SITE_URL, bodies).filter((page) => !contentFiles.has(page.file) && !existsSync(resolve(dist, page.file)));
    for (const page of [...pages, ...content.files]) writeFileSync(resolve(dist, page.file), page.html);
    // One page per shard (/shards/<slug>).
    const shards = shardPageMetas(data.fusion, data.rates, data.descriptions);
    const shardPages = buildShardPages(template, shards, bodies);
    mkdirSync(resolve(dist, "shards"), { recursive: true });
    for (const page of shardPages) writeFileSync(resolve(dist, page.file), page.html);
    writeFileSync(resolve(dist, "404.html"), buildNotFoundPage(template));
    writeFileSync(resolve(dist, "_redirects"), buildRedirects());
    const lastmod = new Date().toISOString().replace(/\.\d{3}Z$/, "+00:00");
    const urls = [...SITE_ROUTES.filter((route) => route.indexed).map((route) => `${SITE_URL}${route.path}`), ...shards.map((shard) => shard.url)];
    writeFileSync(resolve(dist, "sitemap.xml"), buildSitemap(urls, lastmod));
    // TODO(S8, share-core): buildShareMeta(data.fusion, data.rates, dataVersion) from src/share/meta.ts once committed.
    writeFileSync(resolve(dist, SHARE_META_FILE), JSON.stringify(shareMetaStandIn(data.fusion, dataVersion)));
    console.log(
      `static-pages: wrote ${pages.length} route pages, ${content.files.length} standalone pages, ${shardPages.length} shard pages, ${urls.length} sitemap URLs and ${SHARE_META_FILE} (data ${dataVersion})`,
    );
  },
});

// The content pages (Guide, About, Privacy) are Markdown in src/content/: `import guide from "./guide.md"` gets the
// parsed ContentDoc (src/content/markdown.ts, types in md-modules.d.ts), in dev and at build, so the app ships no Markdown
// parser. A file outside the supported subset fails with its file and line (the dev overlay, or the build). `?raw` and
// `?url` imports are left to Vite.
const contentMarkdownPlugin = (): Plugin => {
  const contentDir = resolve(__dirname, "src/content");
  return {
    name: "content-markdown",
    enforce: "pre",
    transform(code, id) {
      const [file, query = ""] = id.split("?", 2);
      if (!file.endsWith(".md") || /(?:^|&)(?:raw|url)(?:[=&]|$)/.test(query)) return null;
      const inside = relative(contentDir, file);
      if (!inside || inside.startsWith("..") || isAbsolute(inside)) return null;
      const doc = parseMarkdown(code, relative(__dirname, file).replace(/\\/g, "/"));
      return { code: `export default ${JSON.stringify(doc)};`, map: null };
    },
  };
};

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const isGitHubPages = mode === "production" && env.GITHUB_PAGES === "true";
  // The data version share codes carry (src/seo/shareBuild.ts): one value for the app (define), share-meta.json and,
  // through vitest.config.ts, the tests. Read when the config loads: a data change needs a dev-server restart.
  const dataVersion = readShareDataVersion(__dirname);

  return {
    // The static pages are for the Cloudflare Pages deploy at skyshards.com, not the /SkyShards/ GitHub Pages build.
    plugins: [contentMarkdownPlugin(), react(), tailwindcss(), ...(isGitHubPages ? [] : [staticPagesPlugin(dataVersion)])],
    define: { __SHARE_DATA_VERSION__: JSON.stringify(dataVersion) },
    // GITHUB_PAGES=true builds for the /SkyShards/ project path; the router derives its basename from BASE_URL.
    base: isGitHubPages ? "/SkyShards/" : "/",
    server: {
      // Local-only folders (docs, research, scratch, headless Chrome profiles in tmp/) are not part of the app;
      // watching them crashes the dev server with EBUSY on locked browser-profile files.
      watch: { ignored: ["**/tmp/**", "**/research/**", "**/docs/**", "**/tools/**", "**/.claude/**", "**/.dsh/**", "**/.git-local/**", "**/.screenshots/**"] },
      proxy: {
        // In dev, hypixelService calls /api so the backend needs no CORS setup. Target is set in .env.local.
        "/api": {
          target: env.VITE_API_TARGET || "https://api.skyshards.com",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ["react", "react-dom", "react-router-dom"],
            icons: ["lucide-react"],
          },
        },
      },
      target: "es2015",
      sourcemap: false,
      chunkSizeWarningLimit: 1000,
    },
  };
});
