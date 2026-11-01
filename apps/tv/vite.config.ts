import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Vite plugin: intercept GET /api/pages/:num and serve from fixtures/<num>.tti.
 * Returns 404 if the fixture file is not found.
 */
function fixtureApiPlugin() {
  return {
    name: "fixture-api",
    configureServer(server: import("vite").ViteDevServer) {
      server.middlewares.use("/api/pages", (req, res, next) => {
        const num = parsePageNum(req.url ?? "");
        if (!num) { next(); return; }
        serveFixture(num, res);
      });
    },
    configurePreviewServer(server: import("vite").PreviewServer) {
      server.middlewares.use("/api/pages", (req, res, next) => {
        const num = parsePageNum(req.url ?? "");
        if (!num) { next(); return; }
        serveFixture(num, res);
      });
    },
  };
}

function parsePageNum(url: string): string | null {
  // url is the part after /api/pages, e.g. "/100" or "/100/"
  const num = url.replace(/^\//, "").replace(/\/.*$/, "").split("?")[0] ?? "";
  return /^\d{3}$/.test(num) ? num : null;
}

function serveFixture(num: string, res: import("node:http").ServerResponse): void {
  const fixturePath = path.resolve(__dirname, "fixtures", `${num}.tti`);
  if (!fs.existsSync(fixturePath)) {
    res.statusCode = 404;
    res.end("Not Found");
    return;
  }
  const content = fs.readFileSync(fixturePath, "utf8");
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(content);
}

export default defineConfig({
  plugins: [fixtureApiPlugin()],
  resolve: {
    alias: {
      "@atlas/teletext": path.resolve(__dirname, "../../packages/teletext/src/index.ts"),
    },
  },
  // Public stand behind the Cloudflare tunnel; Vite rejects unknown Host headers otherwise.
  preview: { allowedHosts: ["teletext.ihor.work"] },
  build: {
    target: "es2022",
    outDir: "dist",
  },
});
