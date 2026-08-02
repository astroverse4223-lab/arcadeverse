'use strict';

/**
 * ArcadeVerse web host.
 *
 * Serves two things from one process, with no runtime dependencies at all so
 * `npm ci --omit=dev` installs nothing on the deployment target:
 *
 *   /       the landing page          (website/)
 *   /play/  the arcade, playable      (src/)
 *
 * The renderer already degrades gracefully without the Electron preload
 * bridge — saves fall back to localStorage, captures fall back to downloads —
 * so `src/` runs unmodified in a browser.
 */

const http = require('node:http');
const api = require('./api.js');
const db = require('./db.js');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const { pipeline } = require('node:stream');

const ROOT = path.join(__dirname, '..');
// Changes on every process start, so a redeploy is detectable by the client.
const BUILD_ID = `${require('../package.json').version}-${Date.now().toString(36)}`;
const SITE_DIR = path.join(ROOT, 'website');
const APP_DIR = path.join(ROOT, 'src');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.map']);

/**
 * The app ships a CSP in its own meta tag; these are the transport-level
 * headers that meta tags cannot set.
 */
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=(), interest-cohort=()',
};

/* ------------------------------------------------------------------ *
 * Routing                                                             *
 * ------------------------------------------------------------------ */

/**
 * Map a request path to a file on disk.
 * @returns {{ file: string, immutable: boolean } | null}
 */
function resolveTarget(pathname) {
  // /play and /play/... -> src/
  if (pathname === '/play' || pathname === '/play/') {
    return { file: path.join(APP_DIR, 'index.html'), immutable: false };
  }
  if (pathname.startsWith('/play/')) {
    const rel = decodeURIComponent(pathname.slice('/play/'.length));
    const file = path.normalize(path.join(APP_DIR, rel));
    if (!isInside(file, APP_DIR)) return null;
    return { file, immutable: false };
  }

  // Everything else -> website/
  const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  let file = path.normalize(path.join(SITE_DIR, rel));
  if (!isInside(file, SITE_DIR)) return null;
  // Allow /faq -> /faq.html style extensionless URLs.
  if (!path.extname(file) && fs.existsSync(`${file}.html`)) file += '.html';
  return { file, immutable: /\.(png|jpg|jpeg|gif|svg|ico|woff2)$/i.test(file) };
}

function isInside(target, base) {
  const rel = path.relative(base, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/* ------------------------------------------------------------------ *
 * Server                                                              *
 * ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  const started = process.hrtime.bigint();

  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    // The JSON API owns /api/*; everything else is a static file.
    if (pathname.startsWith('/api/')) {
      if (await api.handle(req, res, url)) return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
    }

    // Always available, even with no database, and never cached.
    if (pathname === '/version') {
      return send(res, 200, JSON.stringify({ build: BUILD_ID }), {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      });
    }

    if (pathname === '/healthz') {
      return send(res, 200, JSON.stringify({ ok: true, uptime: process.uptime(), db: db.status() }), {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
    }

    // Keep the trailing slash on /play so relative asset paths resolve.
    if (pathname === '/play') {
      res.writeHead(301, { Location: '/play/', ...SECURITY_HEADERS });
      return res.end();
    }

    const target = resolveTarget(pathname);
    if (!target) return notFound(res);

    let stat;
    try {
      stat = await fsp.stat(target.file);
    } catch {
      return notFound(res);
    }
    if (stat.isDirectory()) {
      const indexFile = path.join(target.file, 'index.html');
      if (!fs.existsSync(indexFile)) return notFound(res);
      target.file = indexFile;
      stat = await fsp.stat(indexFile);
    }

    const ext = path.extname(target.file).toLowerCase();
    const etag = `W/"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`;

    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, ...SECURITY_HEADERS });
      return res.end();
    }

    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': target.immutable
        ? 'public, max-age=604800'
        : ext === '.html' ? 'no-cache' : 'public, max-age=0, must-revalidate',
      ETag: etag,
      'Last-Modified': stat.mtime.toUTCString(),
      ...SECURITY_HEADERS,
    };

    if (req.method === 'HEAD') {
      headers['Content-Length'] = String(stat.size);
      res.writeHead(200, headers);
      return res.end();
    }

    const accepts = req.headers['accept-encoding'] || '';
    const useGzip = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(accepts) && stat.size > 1024;

    if (useGzip) {
      headers['Content-Encoding'] = 'gzip';
      headers.Vary = 'Accept-Encoding';
      res.writeHead(200, headers);
      pipeline(fs.createReadStream(target.file), zlib.createGzip({ level: 6 }), res, () => {});
    } else {
      headers['Content-Length'] = String(stat.size);
      res.writeHead(200, headers);
      pipeline(fs.createReadStream(target.file), res, () => {});
    }

    res.on('close', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      if (process.env.LOG_REQUESTS !== 'false') {
        console.log(`${req.method} ${pathname} ${res.statusCode} ${ms.toFixed(1)}ms`);
      }
    });
  } catch (err) {
    console.error('[server] request failed', err);
    if (!res.headersSent) send(res, 500, 'Internal server error');
    else res.end();
  }
});

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...SECURITY_HEADERS,
    ...headers,
  });
  res.end(body);
}

function notFound(res) {
  const custom = path.join(SITE_DIR, '404.html');
  if (fs.existsSync(custom)) {
    const body = fs.readFileSync(custom);
    res.writeHead(404, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': body.length,
      ...SECURITY_HEADERS,
    });
    return res.end(body);
  }
  return send(res, 404, 'Not found');
}

// Bring the database up before accepting traffic, but never block the static
// site on it: the arcade must still serve if the database is down.
db.init().catch((err) => console.error('[db] init threw', err));

server.listen(PORT, HOST, () => {
  console.log(`ArcadeVerse web host listening on http://${HOST}:${PORT}`);
  console.log(`  landing page  http://localhost:${PORT}/`);
  console.log(`  play in browser  http://localhost:${PORT}/play/`);
});

// Railway sends SIGTERM on redeploy; close cleanly so in-flight requests finish.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`${signal} received, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
