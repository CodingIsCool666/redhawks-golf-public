import { writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import firebaseConfig from "./firebase.json" with { type: "json" };
import { readFirebaseEnvironment } from "./src/infrastructure/firebase/firebaseEnvironment.ts";

const hostingConfig = (sample: boolean): Plugin => ({
  name: "redhawks-hosting-config",
  apply: "build",
  async writeBundle({ dir }, bundle) {
    if (!dir) this.error("Hosting requires a build output directory.");
    const output = resolve(dir);
    // Exact paths give only this build's hashed files the immutable policy.
    const versionedAssets = Object.keys(bundle)
      .filter((file) =>
        /^assets\/[\w-][\w.-]*-[\w-]{8}\.[a-z0-9]+$/i.test(file),
      )
      .sort();
    const hosting = {
      ...firebaseConfig.hosting,
      rewrites: [
        ...firebaseConfig.hosting.rewrites,
        ...(sample
          ? [{ regex: "^/preview(/.*)?$", destination: "/index.html" }]
          : []),
      ],
      public: basename(output),
      headers: [
        ...firebaseConfig.hosting.headers,
        ...versionedAssets.map((file) => ({
          source: `/${file}`,
          headers: [
            {
              key: "Cache-Control",
              value: "public, max-age=31536000, immutable",
            },
          ],
        })),
      ],
    };
    await writeFile(
      `${output}.firebase.json`,
      `${JSON.stringify({ hosting }, null, 2)}\n`,
    );
  },
});

export default defineConfig(({ mode, command }) => {
  const config = {
    plugins: [
      react(),
      tailwindcss(),
      hostingConfig(mode === "emulator"),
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
          globPatterns: ["**/*.{css,html,js,png,webp,webmanifest,woff2}"],
          globIgnores: ["**/404.html"],
          navigateFallback: "/index.html",
          navigateFallbackDenylist: [
            /^\/__\//,
            /^\/auth\/action(?:\/|$)/,
            /^\/(?:assets|icons)(?:[/?]|$)/,
            /^\/404\.html(?:\?|$)/,
            /^\/dm-sans-license\.txt(?:\?|$)/,
          ],
          clientsClaim: true,
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    server: { host: "127.0.0.1", strictPort: true },
    preview: { host: "127.0.0.1", strictPort: true },
  };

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
