import mdx from "@astrojs/mdx";
import preact from "@astrojs/preact";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  integrations: [preact(), mdx()],
  vite: {
    // Astro's build and check commands can replace dependencies the dev server is still serving
    cacheDir: process.env.NODE_ENV === "development" ? "node_modules/.vite-dev" : "node_modules/.vite",
    plugins: [tailwindcss()],
    worker: { format: "es" },
  },
});
