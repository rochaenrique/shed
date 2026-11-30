import type { MetadataRoute } from "next";

/** Installable app (TODO R4.5): the daily loop runs on a phone. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "shed — time allocation planner",
    short_name: "shed",
    description: "Plan hours across deadlines, then check off your day.",
    start_url: "/",
    display: "standalone",
    background_color: "#18181b",
    theme_color: "#18181b",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
