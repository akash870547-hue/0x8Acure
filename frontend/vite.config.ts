import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  root: "frontend",
  publicDir: false,
  envDir: process.cwd(),
  plugins: [react(), tailwindcss()],
  base: process.env.GITHUB_ACTIONS === "true" ? "/0x8Acure/app/" : process.env.NODE_ENV === "production" ? "/app/" : "/",
  build: { manifest: true, outDir: "../public/app", emptyOutDir: true },
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow: ["frontend", "node_modules", "data/modulesData.js", "data/materialsData.js"].map(file => path.resolve(file)) },
    proxy: { "/api": "http://localhost:8080" }
  }
});
