import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const isolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "credentialless",
};

const apiProxy = {
  "/api": {
    target: "http://localhost:8787",
    changeOrigin: true,
    configure(proxy: import("vite").HttpProxy.ProxyServer) {
      proxy.on("proxyReq", (proxyReq) => {
        proxyReq.setHeader("origin", "http://localhost:8787");
      });
    },
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    port: 5173,
    host: true,
    headers: isolationHeaders,
    proxy: apiProxy,
  },
  preview: {
    port: 4173,
    headers: isolationHeaders,
    proxy: apiProxy,
  },
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: "hidden",
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("src/data/openings.json")) return "openings-data";
          if (id.includes("node_modules/react") || id.includes("node_modules/scheduler")) {
            return "vendor-react";
          }
          if (id.includes("node_modules/chess.js")) return "vendor-chess";
          if (id.includes("node_modules/@tanstack")) return "vendor-tanstack";
          return undefined;
        },
      },
    },
  },
});
