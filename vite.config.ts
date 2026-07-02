import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { readFirebaseEnvironment } from "./src/infrastructure/firebase/firebaseEnvironment.ts";

const config = {
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      manifest: {
        id: "/",
        name: "Redhawks Golf",
        short_name: "Redhawks Golf",
        start_url: "/",
        scope: "/",
        display: "standalone",
        theme_color: "#f7f6f2",
        background_color: "#f7f6f2",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{css,html,js,png,webp,webmanifest}"],
        globIgnores: ["**/404.html"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [
          /^\/__\//,
          /^\/auth\/action(?:\/|$)/,
          /^\/(?:assets|icons)(?:[/?]|$)/,
          /^\/404\.html(?:\?|$)/,
        ],
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { host: "127.0.0.1", strictPort: true },
  preview: { host: "127.0.0.1", strictPort: true },
};

export default defineConfig(({ mode, command }) => {
  if (mode !== "hosted") return config;

  if (
    command === "build" &&
    !readFirebaseEnvironment(
      mode,
      loadEnv(mode, process.cwd(), "VITE_FIREBASE_"),
    )
  ) {
    throw new Error(
      "Hosted Firebase configuration is missing or invalid. Check .env.hosted.local against .env.example.",
    );
  }

  return { ...config, build: { outDir: ".artifacts/hosted" } };
});
