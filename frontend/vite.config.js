import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During development the API runs on port 3000 (backend: node src/server.js) and Vite forwards /api to it.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:3000' } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 1500 },
});
