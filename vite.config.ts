import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'esnext',
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
});
