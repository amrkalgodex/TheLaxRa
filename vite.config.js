import { defineConfig } from 'vite';

const apiTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:4000';

export default defineConfig({
  root: 'web',
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    // Uploaded images and the JSON API are served by the Express process.
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false },
      '/uploads': { target: apiTarget, changeOrigin: false },
    },
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
});
