import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // Listen on all interfaces so the port published by the container is reachable.
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': process.env.API_URL ?? 'http://localhost:3000',
    },
  },
});
