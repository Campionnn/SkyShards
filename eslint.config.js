import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import { globalIgnores } from "eslint/config";

export default tseslint.config([
  // Build output, local design-sync tooling caches, and local-only folders (docs, research, skills, scratch)
  // that are not part of the main repo but live in the same working tree.
  globalIgnores(["dist", ".design-sync", ".ds-sync", ".claude", ".dsh", ".git-local", "docs", "research", "tmp", "tools", ".screenshots", ".wrangler"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended, reactHooks.configs["recommended-latest"], reactRefresh.configs.vite],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
  },
  {
    // Node-side code: build scripts and tool configs.
    files: ["scripts/**/*.ts", "*.config.{js,ts}"],
    languageOptions: {
      globals: globals.node,
    },
  },
]);
