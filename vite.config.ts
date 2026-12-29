import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

const apiProxy = {
  '/api': {
    target: 'http://localhost:8787',
    changeOrigin: true,
    configure: (proxy: any) => {
      // Present requests as same-origin localhost so Better Auth trusts them
      // even when the dev server is opened from a phone on the LAN.
      proxy.on('proxyReq', (proxyReq: any) => {
        proxyReq.setHeader('origin', 'http://localhost:8787');
      });
    },
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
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
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('src/data/openings.json')) return 'openings-data';
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'vendor-react';
          if (id.includes('node_modules/chess.js')) return 'vendor-chess';
          return undefined;
        },
      },
    },
  },
});
