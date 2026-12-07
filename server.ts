import './server/utils/domPolyfill.ts';
import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import app from './server/app.ts';

const PORT = 3000;

// Vite Middleware for Development / Static Hosting for Production
async function bootstrapServer() {
  const clientDistPath = path.join(process.cwd(), 'dist');
  const hasClientDist = fs.existsSync(path.join(clientDistPath, 'index.html'));

  if (process.env.NODE_ENV === 'production' && hasClientDist) {
    app.use(express.static(clientDistPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  } else {
    const viteInstance = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(viteInstance.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Smart Study Assistant Engine] Server active on port ${PORT}`);
  });
}

bootstrapServer();
