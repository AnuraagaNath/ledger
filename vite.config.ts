import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  base: '/ledger/',
  plugins: [react()],
  resolve: {
    alias: {
      '@core': path.resolve(__dirname, 'src/core'),
      '@ports': path.resolve(__dirname, 'src/ports'),
      '@application': path.resolve(__dirname, 'src/application'),
      '@adapters': path.resolve(__dirname, 'src/adapters'),
      '@ui': path.resolve(__dirname, 'src/ui'),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
