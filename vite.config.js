import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // Listen on all interfaces so the port published by the container is reachable.
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      // Keep the browser's Host header: the API checks it (and Origin) to
      // refuse DNS rebinding and cross-site requests.
      '/api': { target: process.env.API_URL ?? 'http://localhost:3000', changeOrigin: false },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        // Third-party code changes less often than the app: separate chunks
        // let browsers keep them cached across releases.
        codeSplitting: {
          groups: [
            { name: 'vim', test: /node_modules[\\/]@replit/ },
            { name: 'codemirror', test: /node_modules/ },
          ],
        },
      },
    },
  },
});
