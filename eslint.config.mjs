import { defineConfig, globalIgnores } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

export default defineConfig([
  ...next,
  ...typescript,
  globalIgnores(["pages-app/**", "**/.next/**", "**/out/**", "**/dist/**", ".venv/**", "**/next-env.d.ts", "**/playwright-report/**", "**/test-results/**"]),
  { settings: { next: { rootDir: "apps/web" }, react: { version: "19.3" } } },
]);
