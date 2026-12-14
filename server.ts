import 'dotenv/config';
import http from 'http';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseAllowedCorsOrigins } from './src/lib/api.ts';
import { createApiRateLimitMiddleware } from './server/rateLimiter.ts';
import { apiErrorHandler, securityHeadersMiddleware } from './server/apiSecurity.ts';
import { mapAnimeGenreToLibrary } from './server/serverUtils.ts';
import { registerCatalogRoutes } from './server/catalogRoutes.ts';
import { registerImportRoutes } from './server/importRoutes.ts';
import { registerLibraryRoutes } from './server/libraryRoutes.ts';
import { registerDriveStreamRoutes } from './server/driveStreamRoutes.ts';
import { registerMalAuthRoutes } from './server/malAuthRoutes.ts';
import { registerGeminiAiRoutes } from './server/geminiAi.ts';
import { registerRecapMediaRoutes } from './server/recapMedia.ts';
import { registerImdbImportRoutes } from './server/imdbImport.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;

app.use(securityHeadersMiddleware);

const ALLOWED_CORS_ORIGINS = parseAllowedCorsOrigins(
  process.env.ALLOWED_CORS_ORIGINS,
  process.env.APP_URL
);

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && ALLOWED_CORS_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PATCH, DELETE, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization'
    );
    res.setHeader('Access-Control-Max-Age', '86400');
  }

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  next();
});

app.use('/api', createApiRateLimitMiddleware());
app.use(cookieParser());
app.use(express.json({ limit: '4mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Modular domain route registrations
registerCatalogRoutes(app);
registerImportRoutes(app);
registerLibraryRoutes(app);
registerDriveStreamRoutes(app);
registerMalAuthRoutes(app, {
  allowedCorsOrigins: ALLOWED_CORS_ORIGINS,
  mapAnimeGenreToLibrary,
});
registerGeminiAiRoutes(app);
registerRecapMediaRoutes(app);
registerImdbImportRoutes(app);

// Centralized JSON error handler for all /api/* routes (including malformed JSON bodies)
app.use('/api', apiErrorHandler);

async function startServer() {
  const httpServer = http.createServer(app);

  // Serve GitHub Pages landing & interactive demo site locally at /docs
  const docsPath = path.resolve(__dirname, 'docs');
  app.use('/docs', express.static(docsPath));

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`REPLAY server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
