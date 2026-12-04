import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development, /api is proxied to the Fastify server so the session cookie
// stays first-party (same origin).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': { target: `http://127.0.0.1:${process.env.SERVER_PORT ?? 8787}`, changeOrigin: false },
    },
  },
});
