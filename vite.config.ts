import { defineConfig } from "vite";
import { resolve } from "node:path";

// Two pages: the real overlay (loaded by the app) and a browser playground
// for tuning animations with hot reload (`pnpm dev`, open /preview.html).
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        overlay: resolve(__dirname, "index.html"),
        preview: resolve(__dirname, "preview.html"),
      },
    },
  },
});
