import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { isMigrationFile } from "./scripts/migration-plan.mjs";

/** The files `src/lib/db.ts` globs — same directory, same non-recursive scope. */
function hasGlobbedMigrations(root: string): boolean {
  try {
    return readdirSync(join(root, "migrations")).some(isMigrationFile);
  } catch {
    return false;
  }
}

/**
 * Finish PGLite bootstrap during dev-server setup (before traffic). Vite awaits
 * async `configureServer` hooks. Production: `src/lib/db` kicks `ensureDbReady`
 * on import.
 *
 * Vite awaiting the hook puts this on time-to-first-render, so an app with no
 * migrations — no schema to apply — skips it entirely rather than paying for a
 * PGLite instance it never queries.
 */
function pgliteBootstrapPlugin(): Plugin {
  return {
    name: "app-builder:pglite-bootstrap",
    apply: "serve",
    async configureServer(server) {
      if (!hasGlobbedMigrations(server.config.root)) return;
      try {
        const mod = (await server.ssrLoadModule("/src/lib/db.ts")) as {
          ensureDbReady?: () => Promise<void>;
        };
        if (typeof mod.ensureDbReady === "function") {
          await mod.ensureDbReady();
        }
      } catch (err) {
        console.error("[app-builder] DB bootstrap failed:", err);
        throw err;
      }
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  // `KOVANICA_PUBLIC_*` carries public network config (seed DNS names, ports)
  // into the client bundle — see src/lib/public-config.ts and .env.example.
  envPrefix: ["VITE_", "KOVANICA_PUBLIC_"],
  server: {
    host: "0.0.0.0",
    port: 8080,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 8081,
    strictPort: true,
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    pgliteBootstrapPlugin(),
    tailwindcss(),
    tanstackStart(),
    ...(command === "build" || isPreview
      ? [
          nitro({
            // Vercel stays the default. VPS: NITRO_PRESET=node-server
            // writes .output/server/index.mjs for pm2 on 127.0.0.1:3000.
            preset: process.env.NITRO_PRESET === "node-server" ? "node-server" : "vercel",
            // Auto-registers server/middleware/* if added later.
            serverDir: "./server",
            // Static files (/assets/*, public/*) are served before the Start
            // request middleware, so they get the header-only subset here. The
            // CSP (per-request nonce) and the rest live in src/start.ts.
            routeRules: {
              "/**": {
                headers: {
                  "strict-transport-security": "max-age=31536000; includeSubDomains",
                  "x-content-type-options": "nosniff",
                },
              },
            },
          }),
        ]
      : []),
    viteReact(),
  ],
}));
