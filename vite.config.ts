import { defineConfig } from 'vite';
export default defineConfig({
  server: { proxy: { '/api': 'http://127.0.0.1:5501' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
