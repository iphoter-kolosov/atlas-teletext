import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: false,
    include: ["src/**/*.test.ts", "src/**/*.prop.test.ts"],
  },
  resolve: {
    alias: {
      "@atlas/teletext": path.resolve(__dirname, "../../packages/teletext/src/index.ts"),
    },
  },
});
