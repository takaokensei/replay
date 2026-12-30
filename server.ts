import 'dotenv/config';
import { resolveSharedTicket } from './server/mediaTickets.ts';
import { inspectMediaRuntime, mediaMetrics } from './server/mediaRuntime.ts';
import http from 'http';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseAllowedCorsOrigins } from './src/lib/api.ts';
import { DEV_SW_CLEANUP_SCRIPT } from './src/lib/boot-recovery.ts';
import { createApiRateLimitMiddleware } from './server/rateLimiter.ts';
import { apiErrorHandler, securityHeadersMiddleware } from './server/apiSecurity.ts';
import { createHttpCompressionMiddleware } from './server/httpCompression.ts';
import { mapAnimeGenreToLibrary } from './server/serverUtils.ts';
import { registerCatalogRoutes } from './server/catalogRoutes.ts';
import { registerImportRoutes } from './server/importRoutes.ts';
import { registerLibraryRoutes } from './server/libraryRoutes.ts';
import { registerDriveStreamRoutes } from './server/driveStreamRoutes.ts';
import { registerAnimeSkipRoutes } from './server/animeSkipRoutes.ts';
import { registerMalAuthRoutes } from './server/malAuthRoutes.ts';
import { registerGeminiAiRoutes } from './server/geminiAi.ts';
import { registerSubtitleTranslateRoutes } from './server/subtitleTranslateRoutes.ts';
import { registerRecapMediaRoutes } from './server/recapMedia.ts';
import { registerImdbImportRoutes } from './server/imdbImport.ts';
import { getMediaBinaries } from './server/mediaBinaries.ts';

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
      'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Replay-Profile-Id'
    );
    res.setHeader('Access-Control-Max-Age', '86400');
  }

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  next();
});

const httpCompression = createHttpCompressionMiddleware();
app.use('/api', httpCompression);
app.use('/api', createApiRateLimitMiddleware());
app.use(cookieParser());
app.use(express.json({ limit: '4mb' }));

app.get('/api/health', (_req, res) => {
  const media = getMediaBinaries();
  res.json({
    ok: true,
    media: {
      ffmpeg: media.ffmpegAvailable,
      ffprobe: media.ffprobeAvailable,
      hls: media.hlsAvailable,
    },
  });
});

// Modular domain route registrations
registerCatalogRoutes(app);
registerImportRoutes(app);
registerLibraryRoutes(app);
const media = inspectMediaRuntime();
app.get('/api/media/ready', (_req, res) => {
  res.set('Cache-Control', 'no-store').status(media.ready ? 200 : 503).json(media);
});
app.use('/api/drive', mediaMetrics, (req, res, next) => {
  const route = req.path.split('/')[1];
  const requiresEncoder = ['hls', 'transcode', 'subtitle', 'thumb', 'subtitle-autosync'].includes(route);
  if ((route === 'probe' && !media.probe) || (route === 'hls' && !media.ready) ||
      (requiresEncoder && !media.encode)) {
    res.set('Cache-Control', 'no-store').status(503).json({ code: 'MEDIA_UNAVAILABLE' });
    return;
  }
  next();
});
app.use('/api/drive', resolveSharedTicket);
registerDriveStreamRoutes(app);
registerAnimeSkipRoutes(app);
registerMalAuthRoutes(app, {
  allowedCorsOrigins: ALLOWED_CORS_ORIGINS,
  mapAnimeGenreToLibrary,
});
registerGeminiAiRoutes(app);
registerSubtitleTranslateRoutes(app);
registerRecapMediaRoutes(app);
registerImdbImportRoutes(app);

// Centralized JSON error handler for all /api/* routes (including malformed JSON bodies)
app.use('/api', apiErrorHandler);

async function startServer() {
  const httpServer = http.createServer(app);
  // Run synchronous media cleanup on container termination as well as normal exit.
  process.once('SIGTERM', () => {
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });

  // Serve GitHub Pages landing & interactive demo site locally at /docs
  const docsPath = path.resolve(__dirname, 'docs');
  app.use('/docs', httpCompression, express.static(docsPath));

  if (process.env.NODE_ENV !== 'production') {
    // In dev mode, serve a self-unregistering Service Worker so any browser
    // that previously registered a SW on this origin immediately evicts it
    // instead of intercepting Vite dev modules or serving stale HTML.
    app.get('/sw.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(DEV_SW_CLEANUP_SCRIPT);
    });

    // Prevent browsers/iframes from serving stale HTML shell across restarts
    app.use((req, res, next) => {
      if (
        req.method === 'GET' &&
        (req.path === '/' || req.path === '/index.html' || req.accepts('html'))
      ) {
        if (
          !req.path.startsWith('/api/') &&
          !req.path.startsWith('/src/') &&
          !req.path.startsWith('/node_modules/') &&
          !req.path.startsWith('/@') &&
          !/\.(?:js|mjs|ts|tsx|css|svg|png|webp|jpg|jpeg|woff2|json|ico)$/i.test(req.path)
        ) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        }
      }
      next();
    });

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
    app.use(httpCompression);
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        immutable: true,
        maxAge: '1y',
      })
    );
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (/\.(?:js|mjs|css|map|json|svg|png|webp|jpg|jpeg|woff2)$/i.test(req.path)) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`REPLAY server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
