// `import guide from "../content/guide.md"`: contentMarkdownPlugin (vite.config.ts) compiles the file to its ContentDoc in dev
// and at build. `?raw` / `?url` imports stay Vite's own (vite/client types).
declare module "*.md" {
  const doc: import("./types").ContentDoc;
  export default doc;
}
