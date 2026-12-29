import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  copyApprovedEvaluationArtifacts,
  resolveSafeEvaluationPath
} from './src/utils/artifactSecurity';

const EVAL_SOURCE_DIR = path.resolve(__dirname, '../evaluation');

function getMimeType(ext: string): string {
  if (ext === '.json' || ext === '.jsonl') return 'application/json; charset=utf-8';
  if (ext === '.md') return 'text/markdown; charset=utf-8';
  if (ext === '.csv') return 'text/csv; charset=utf-8';
  return 'application/octet-stream';
}

/**
 * Read-only Vite plugin that serves approved ../evaluation/* artifacts during dev/preview
 * and copies only approved artifact extensions into dist/evaluation on build.
 * Never writes to or mutates ../evaluation/.
 */
function readOnlyEvaluationArtifactsPlugin(): Plugin {
  const attachMiddleware = (middlewares: {
    use: (
      fn: (
        req: { url?: string; method?: string },
        res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b?: string) => void },
        next: () => void
      ) => void
    ) => void;
  }) => {
    middlewares.use((req, res, next) => {
      if (!req.url || !req.url.startsWith('/evaluation/')) {
        return next();
      }
      const resolution = resolveSafeEvaluationPath(
        req.url,
        req.method || 'GET',
        EVAL_SOURCE_DIR
      );
      if (!resolution.ok) {
        res.statusCode = resolution.statusCode;
        res.end(resolution.reason);
        return;
      }
      res.setHeader('Content-Type', getMimeType(resolution.extension));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      fs.createReadStream(resolution.filePath).pipe(res as unknown as NodeJS.WritableStream);
    });
  };

  return {
    name: 'read-only-evaluation-artifacts',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
    closeBundle() {
      const destDir = path.resolve(__dirname, 'dist/evaluation');
      copyApprovedEvaluationArtifacts(EVAL_SOURCE_DIR, destDir);
    }
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), readOnlyEvaluationArtifactsPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  },
  server: {
    port: 5174
  }
});
