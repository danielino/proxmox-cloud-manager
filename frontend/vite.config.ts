import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';

// ─── noVNC ESM bundle plugin ──────────────────────────────────────────────
// noVNC npm package ships CJS only. This plugin uses esbuild to compile
// rfb.js (+ all its deps) into a single ESM file at public/novnc/rfb.bundle.js
// on every Vite startup (dev and build). The file is gitignored.
function novncPlugin(): Plugin {
  const entry = path.resolve(
    __dirname,
    'node_modules/@novnc/novnc/lib/rfb.js',
  );
  const outfile = path.resolve(__dirname, 'public/novnc/rfb.bundle.js');

  async function bundle() {
    const { build } = await import('esbuild');
    await build({
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      outfile,
      minify: false,
      logLevel: 'silent',
    });
  }

  return {
    name: 'novnc-bundle',
    async buildStart() {
      await bundle();
    },
  };
}

export default defineConfig({
  plugins: [react(), novncPlugin()],

  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@cloud-manager/shared': path.resolve(__dirname, '../shared'),
    },
  },

  server: {
    port: parseInt(process.env.VITE_PORT ?? '5173'),
    strictPort: false, // auto-increment if port is busy
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
      },
      '/vnc-proxy': {
        target: 'ws://localhost:3001',
        ws: true,
      },
    },
  },

  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'query': ['@tanstack/react-query'],
          'router': ['@tanstack/react-router'],
          'patternfly': ['@patternfly/react-core', '@patternfly/react-icons'],
        },
      },
    },
  },
});
