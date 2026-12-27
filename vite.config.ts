import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

function tesseractDataPlugin(): Plugin {
  const sourceFile = path.resolve(
    __dirname,
    'node_modules/@tesseract.js-data/eng/4.0.0/eng.traineddata.gz',
  );
  const publicPath = '/tessdata/eng.traineddata.gz';

  return {
    name: 'tesseract-data',
    configureServer(server) {
      server.middlewares.use(publicPath, (_req, res, next) => {
        if (!fs.existsSync(sourceFile)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/gzip');
        fs.createReadStream(sourceFile).pipe(res);
      });
    },
    generateBundle() {
      if (!fs.existsSync(sourceFile)) return;
      this.emitFile({
        type: 'asset',
        fileName: 'tessdata/eng.traineddata.gz',
        source: fs.readFileSync(sourceFile),
      });
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [react(), tesseractDataPlugin()],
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
