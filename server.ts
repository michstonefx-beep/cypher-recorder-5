import express from 'express';
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';

const PORT = 3000;
const ROOT_DIR = process.cwd();

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  'target',
  '.aistudio',
  'public',
]);

const EXCLUDED_FILES = new Set([
  '.env',
  'server.js',
  'bun.lock',
  'cypher-recorder-tauri-project.zip',
]);

function addDirectoryToZip(zip: JSZip, dirPath: string, zipBase: string) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      const nextDir = path.join(dirPath, entry.name);
      const nextBase = zipBase ? `${zipBase}/${entry.name}` : entry.name;
      addDirectoryToZip(zip, nextDir, nextBase);
    } else if (entry.isFile()) {
      if (EXCLUDED_FILES.has(entry.name)) continue;
      const fullPath = path.join(dirPath, entry.name);
      const zipPath = zipBase ? `${zipBase}/${entry.name}` : entry.name;
      const content = fs.readFileSync(fullPath);
      zip.file(zipPath, content);
    }
  }
}

async function startServer() {
  const app = express();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'Cypher Recorder' });
  });

  app.get('/api/download-project', async (_req, res) => {
    try {
      const zip = new JSZip();
      addDirectoryToZip(zip, ROOT_DIR, 'cypher-recorder');
      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        platform: 'DOS',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="cypher-recorder-tauri-project.zip"',
      );
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to build project ZIP',
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cypher Recorder preview & export server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
