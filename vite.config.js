import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During development, `npm run dev` starts Vite on :5173 and
// proxies /api/* to the existing Node backend (server.js) on :3000, so the
// React app can use the exact same telemetry/settings/state endpoints.
//
// For production, `npm run build` outputs static assets to ./dist,
// which server.js serves directly (see the updated server.js in the repo root).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        // Preserve browser Host so the backend can enforce same-origin writes.
        changeOrigin: false
      }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Split the heavy vendor libraries into their own chunks so no
        // single bundle exceeds Vite's 500 kB warning threshold and each
        // library can be cached independently.
        manualChunks: {
          react: ['react', 'react-dom', 'react-chartjs-2'],
          chart: ['chart.js'],
          xlsx: ['xlsx'],
          leaflet: ['leaflet', 'react-leaflet']
        }
      }
    }
  }
});
