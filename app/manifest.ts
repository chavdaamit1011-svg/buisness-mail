import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OneBox — Business Mail & WhatsApp",
    short_name: "OneBox",
    description:
      "Unified business email and WhatsApp workspace with multi-account sync.",
    start_url: "/inbox",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#f8f8f6",
    theme_color: "#2a7de1",
    icons: [
      {
        src: "/pwa-icon/192",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-icon/512",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-icon/512",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/onebox-logo.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
