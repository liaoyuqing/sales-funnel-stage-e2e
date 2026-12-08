import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://127.0.0.1:8010';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: API_ORIGIN, changeOrigin: true } },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
