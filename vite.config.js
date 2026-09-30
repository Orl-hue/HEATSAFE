import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';

// Frame the existing approved shield as self-contained SVG app icons. The source
// raster is unchanged; this is the same viewBox framing used by BrandLogo.
function appIcons() {
  const icons = () => {
    const logo = fs.readFileSync(new URL('./assets/branding/heatsafe-logo-concept-v2.png', import.meta.url)).toString('base64');
    return [192, 512].map(size => ({ name: `app-icon-${size}.svg`, source: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 640 640"><rect width="640" height="640" rx="100" fill="#0B1220"/><svg x="110" y="84" width="420" height="472" viewBox="64 128 476 532"><image href="data:image/png;base64,${logo}" width="1983" height="793"/></svg></svg>` }));
  };
  return {
    name: 'heatsafe-app-icons',
    generateBundle() { for (const icon of icons()) this.emitFile({ type: 'asset', fileName: icon.name, source: icon.source }); },
    configureServer(server) {
      const assets = icons();
      server.middlewares.use((req, res, next) => {
        const icon = assets.find(asset => req.url?.split('?')[0] === `/${asset.name}`);
        if (!icon) return next();
        res.setHeader('Content-Type', 'image/svg+xml'); res.end(icon.source);
      });
    },
  };
}

// During development, `npm run dev` starts Vite on :5173 and
// proxies /api/* to the existing Node backend (server.js) on :3000, so the
// React app can use the exact same telemetry/settings/state endpoints.
//
// For production, `npm run build` outputs static assets to ./dist,
// which server.js serves directly (see the updated server.js in the repo root).
export default defineConfig({
  plugins: [react(), tailwindcss(), appIcons()],
  // Shared CommonJS implementations also run in Vercel's Node function.
  optimizeDeps: { include: ['heatsafe/shared/heatRisk', 'heatsafe/shared/initialState'] },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        // Preserve browser Host so the backend can enforce same-origin writes.
        changeOrigin: false
      }
    }
  },
  build: {
    commonjsOptions: { include: [/node_modules/, /shared[\\/].*\.cjs$/] },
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
