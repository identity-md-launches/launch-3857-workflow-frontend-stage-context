import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const dist = fileURLToPath(new URL('../dist', import.meta.url));

export default defineConfig({
  base: './',
  plugins: [react(), {
    // `npm run dev` reads the same generated deployment files as the export; run `npm run build` once first.
    name: 'serve-generated-deployment',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? '').split('?')[0] ?? '';
        const generated = /^\/(imd-deployment|proofs|deployment-receipt|abi\/Place)\.json$/.test(path);
        if (!generated || !existsSync(dist + path)) return next();
        response.setHeader('content-type', 'application/json');
        response.end(readFileSync(dist + path));
      });
    },
  }],
  build: { outDir: dist, emptyOutDir: true, chunkSizeWarningLimit: 900 },
});
