import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { glob } from "glob";
import { defineConfig, type UserConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const assetsPath = path.join(__dirname, "src", "assets");

function getEntries(assetsPath: string): Record<string, string> {
  const entries: Record<string, string> = {};
  const resolved = path.resolve(assetsPath);

  if (existsSync(resolved)) {
    const jsFiles = glob.sync(path.resolve(resolved, "js/*.ts")).filter((f) => !f.endsWith(".d.ts"));
    const cssFiles = glob.sync(path.resolve(resolved, "css/*.scss"));

    for (const asset of [...jsFiles, ...cssFiles]) {
      const fileName = path.basename(asset);
      const baseName = fileName.replace(/\.(ts|scss)$/, "");
      const fileType = fileName.endsWith(".ts") ? "js" : "css";
      entries[`${baseName}_${fileType}`] = asset;
    }
  }

  return entries;
}

const baseConfig: UserConfig = {
  build: {
    outDir: "dist/assets",
    emptyOutDir: true,
    rollupOptions: {
      input: getEntries(assetsPath),
      output: {
        format: "es",
        entryFileNames: "js/[name]-[hash].js",
        chunkFileNames: "js/[name]-[hash].js",
        assetFileNames: (assetInfo) => {
          if (assetInfo.name?.endsWith(".css")) {
            return "css/[name]-[hash][extname]";
          }
          return "assets/[name]-[hash][extname]";
        }
      }
    },
    sourcemap: process.env.NODE_ENV !== "production",
    minify: process.env.NODE_ENV === "production",
    manifest: true
  },
  css: {
    preprocessorOptions: {
      scss: {
        loadPaths: ["node_modules"]
      }
    },
    devSourcemap: true,
    lightningcss: {
      errorRecovery: true
    }
  },
  resolve: {
    extensions: [".ts", ".js", ".scss", ".css"],
    preserveSymlinks: true
  },
  publicDir: false,
  plugins: [
    // Every target needs an explicit `rename`. vite-plugin-static-copy 4 appends the matched file's own
    // source directory to `dest`, so without one the fonts land at
    // `dist/assets/fonts/node_modules/govuk-frontend/dist/govuk/assets/fonts/…` while the compiled CSS asks
    // for `/assets/fonts/bold-b542beb274-v2.woff2` — and in a built image nothing serves the difference:
    // `configureAssets` only falls back to `node_modules` while the vite middleware is mounted, so the
    // GOV.UK webfonts, the crest and the favicons all 404 in AKS and the service renders in a fallback font.
    // `stripBase: true` drops every directory segment; a number drops that many leading ones.
    viteStaticCopy({
      targets: [
        {
          src: "node_modules/govuk-frontend/dist/govuk/assets/fonts/*",
          dest: "fonts",
          rename: { stripBase: true }
        },
        {
          src: "node_modules/govuk-frontend/dist/govuk/assets/images/*",
          dest: "images",
          rename: { stripBase: true }
        },
        {
          src: "node_modules/govuk-frontend/dist/govuk/assets/manifest.json",
          dest: ".",
          rename: { stripBase: true }
        },
        {
          // Strips `src/pages`, keeping the route-group directories below it: `collectViewPaths` registers
          // every directory as a nunjucks search path, so a doubled `(journey)/(journey)` resolves too —
          // but it makes the built tree a poor guide to the source one.
          src: "src/pages/**/*.{njk,html}",
          dest: "../pages",
          rename: { stripBase: 2 }
        },
        {
          src: "src/assets/images/**/*",
          dest: "images",
          rename: { stripBase: 3 }
        }
      ]
    })
  ]
};

export default defineConfig(baseConfig);
