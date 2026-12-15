import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
  // The workspace shared package is published as CommonJS; pre-bundling it
  // gives the dev server proper named exports (agentEventSchema, ...).
  optimizeDeps: {
    include: ['@alter-ego/shared'],
  },
});
