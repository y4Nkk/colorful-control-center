import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      allow: [".", "../docs/screenshots", "../public", "../package.json"].map(
        (path) => fileURLToPath(new URL(path, import.meta.url)),
      ),
    },
  },
});
