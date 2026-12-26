import { defineConfig } from 'vite';
import { seoAssetsPlugin } from './scripts/seo-assets.mjs';

export default defineConfig({
  base: '/',
  plugins: [seoAssetsPlugin()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
    // Single-page static build: no external requests at runtime.
    assetsInlineLimit: 0,
  },
  server: { port: 5173 },
  preview: { port: 4173, strictPort: true },
});
