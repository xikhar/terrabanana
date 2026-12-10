import { defineConfig } from 'vite';

// `base: './'` keeps the build relocatable (GitHub Pages project sites, file hosting).
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
