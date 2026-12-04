import type { NextConfig } from "next";

/**
 * The desktop app (Tauri, `src-tauri/`) loads a static export: plain files,
 * no server. `SHED_DESKTOP=1 next build` writes it to `out/` (a dev server
 * keeps its own `.next/dev`, so it can run meanwhile).
 */
const desktop = process.env.SHED_DESKTOP === "1";

const nextConfig: NextConfig = {
  /* config options here */
  // a static export can't prerender in parts (Next: "PPR cannot be enabled in export mode");
  // the app renders in the browser, so the desktop build loses nothing without them
  cacheComponents: !desktop,
  partialPrefetching: !desktop,
  reactCompiler: true,
  ...(desktop && { output: "export", images: { unoptimized: true } }),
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
