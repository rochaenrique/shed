import type { NextConfig } from "next";

/**
 * The desktop app (Tauri, `src-tauri/`) loads a static export: plain files,
 * no server. `SHED_DESKTOP=1 next build` writes it to `.next-desktop/` (a dev server
 * keeps its own `.next/dev`, so it can run meanwhile).
 *
 * The server's route handlers (sync and accounts) are `route.api.ts`: only the
 * web build reads that extension, so the static export never sees them.
 */
const desktop = process.env.SHED_DESKTOP === "1";

const nextConfig: NextConfig = {
  /* config options here */
  // a static export can't prerender in parts (Next: "PPR cannot be enabled in export mode");
  // the app renders in the browser, so the desktop build loses nothing without them
  cacheComponents: !desktop,
  partialPrefetching: !desktop,
  reactCompiler: true,
  // SHED_PROFILE=1 next build --profile: source maps, so scripts/profile-app.mjs --cpu can name the code
  productionBrowserSourceMaps: process.env.SHED_PROFILE === "1",
  pageExtensions: desktop ? ["tsx", "ts", "jsx", "js"] : ["tsx", "ts", "jsx", "js", "api.ts"],
  // pg's optional native bindings aren't needed; keep pg out of the bundle
  serverExternalPackages: ["pg"],
  // its own folder, so building the desktop app never touches the web build (or a `next start` using it);
  // an export writes its files there (tauri.conf.json's frontendDist)
  ...(desktop && { output: "export", images: { unoptimized: true }, distDir: ".next-desktop" }),
  // the service worker must never be served from a cache (PWA guide); a static export has no headers
  headers: desktop ? undefined : async () => {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
