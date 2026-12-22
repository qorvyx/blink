import { defineConfig } from "vite";
import { resolve } from "node:path";

// The app loads the overlay and the settings window (which shows
// settings-preview.html in an iframe). preview.html is a browser playground for
// tuning animations with hot reload (`pnpm dev`, open /preview.html); it is not
// part of the build.
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        overlay: resolve(__dirname, "index.html"),
        settings: resolve(__dirname, "settings.html"),
        settingsPreview: resolve(__dirname, "settings-preview.html"),
      },
    },
  },
});
