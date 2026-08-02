'use strict';

/**
 * JSON API: accounts, cloud saves and leaderboards.
 *
 * Returns true when it handled the request, so the static host can fall
 * through to serving files.
 */

const db = require('./db.js');

const MAX_BODY = 512 * 1024;          // saves are a few KB; this is generous
const RATE = { windowMs: 60_000, auth: 12, write: 120, read: 600 };

/* Simple in-process rate limiting. Enough to blunt credential stuffing on a
 * single-instance deployment; a multi-instance setup would need shared state. */
const buckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [key, b] of buckets) if (now > b.reset) buckets.delete(key);
}, 60_000).unref();

function rateLimited(ip, kind) {
  const limit = RATE[kind] ?? RATE.read;
  const key = `${kind}:${ip}`;
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now > b.reset) {
    b = { count: 0, reset: now + RATE.windowMs };
    buckets.set(key, b);
  }
  b.count++;
  return b.count > limit;
}

const clientIp = (req) =>
  (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
  || req.socket.remoteAddress
  || 'unknown';

/**
 * The desktop build runs on the `app://arcadeverse` origin, so every API call
 * from it is cross-origin and needs CORS. Authentication is a Bearer token
 * rather than a cookie, so a wildcard origin carries no ambient-authority
 * risk — a hostile page still cannot obtain anyone's token.
 */
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...CORS_HEADERS,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

const bearer = (req) => {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
};

/**
 * @returns {Promise<boolean>} true when the request was handled here
 */
async function handle(req, res, url) {
  const path = url.pathname;
  if (!path.startsWith('/api/')) return false;

  const ip = clientIp(req);

  // Preflight: answer before any auth or database work.
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return true;
  }

  try {
    // Retries a dropped connection rather than staying offline for the life of
    // the process. The app is designed to work without a backend, so if it is
    // genuinely down, say so plainly.
    if (!db.isReady() && !(await db.ensureReady())) {
      json(res, 503, { error: 'offline', message: 'Cloud features are unavailable.', db: db.status() });
      return true;
    }

    /* ---------- public ---------- */

    if (path === '/api/status' && req.method === 'GET') {
      json(res, 200, { ok: true, cloud: true });
      return true;
    }

    if (path === '/api/leaderboard' && req.method === 'GET') {
      if (rateLimited(ip, 'read')) return json(res, 429, { error: 'rate_limited' }), true;
      const game = url.searchParams.get('game');
      if (!game) return json(res, 400, { error: 'game is required' }), true;
      const rows = await db.leaderboard({
        game,
        mode: url.searchParams.get('mode') || 'all',
        period: url.searchParams.get('period') || 'all',
        limit: Number(url.searchParams.get('limit')) || 50,
        lowerIsBetter: url.searchParams.get('lowerIsBetter') === 'true',
      });
      json(res, 200, {
        entries: rows.map((r, i) => ({
          rank: i + 1,
          playerId: r.player_id,
          name: r.display_name || r.username,
          username: r.username,
          avatar: r.avatar,
          level: r.level,
          score: Number(r.score),
          mode: r.mode,
          at: r.created_at,
        })),
      });
      return true;
    }

    if (path === '/api/leaderboard/global' && req.method === 'GET') {
      if (rateLimited(ip, 'read')) return json(res, 429, { error: 'rate_limited' }), true;
      const rows = await db.globalBoard(Number(url.searchParams.get('limit')) || 50);
      json(res, 200, {
        entries: rows.map((r, i) => ({
          rank: i + 1,
          playerId: r.player_id,
          name: r.display_name || r.username,
          username: r.username,
          avatar: r.avatar,
          level: r.level,
          games: Number(r.games),
          score: Number(r.total),
        })),
      });
      return true;
    }

    /* ---------- auth ---------- */

    if (path === '/api/auth/register' && req.method === 'POST') {
      if (rateLimited(ip, 'auth')) return json(res, 429, { error: 'rate_limited', message: 'Too many attempts. Wait a minute.' }), true;
      const { username, password } = await readBody(req);
      const result = await db.register(username, password);
      if (result.error) return json(res, result.status || 400, { error: result.error }), true;
      json(res, 201, result);
      return true;
    }

    if (path === '/api/auth/login' && req.method === 'POST') {
      if (rateLimited(ip, 'auth')) return json(res, 429, { error: 'rate_limited', message: 'Too many attempts. Wait a minute.' }), true;
      const { username, password } = await readBody(req);
      const result = await db.login(username, password);
      if (result.error) return json(res, result.status || 401, { error: result.error }), true;
      json(res, 200, result);
      return true;
    }

    if (path === '/api/auth/logout' && req.method === 'POST') {
      await db.logout(bearer(req));
      json(res, 200, { ok: true });
      return true;
    }

    /* ---------- authenticated ---------- */

    const player = await db.sessionPlayer(bearer(req));

    if (path === '/api/me' && req.method === 'GET') {
      if (!player) return json(res, 401, { error: 'not_signed_in' }), true;
      json(res, 200, { player: db.publicPlayer(player) });
      return true;
    }

    if (path === '/api/save') {
      if (!player) return json(res, 401, { error: 'not_signed_in' }), true;

      if (req.method === 'GET') {
        const row = await db.loadSave(player.id);
        json(res, 200, { save: row?.save ?? null, updatedAt: row?.updated_at ?? null });
        return true;
      }
      if (req.method === 'PUT') {
        if (rateLimited(ip, 'write')) return json(res, 429, { error: 'rate_limited' }), true;
        const body = await readBody(req);
        if (!body.save || typeof body.save !== 'object') {
          return json(res, 400, { error: 'save must be an object' }), true;
        }
        await db.storeSave(player.id, body.save, {
          displayName: typeof body.displayName === 'string' ? body.displayName.slice(0, 32) : null,
          avatar: typeof body.avatar === 'string' ? body.avatar.slice(0, 8) : null,
          level: Number.isFinite(body.level) ? Math.max(1, Math.min(999, Math.round(body.level))) : null,
        });
        json(res, 200, { ok: true, updatedAt: new Date().toISOString() });
        return true;
      }
    }

    if (path === '/api/score' && req.method === 'POST') {
      if (!player) return json(res, 401, { error: 'not_signed_in' }), true;
      if (rateLimited(ip, 'write')) return json(res, 429, { error: 'rate_limited' }), true;
      const body = await readBody(req);
      if (typeof body.game !== 'string' || !Number.isFinite(body.score)) {
        return json(res, 400, { error: 'game and score are required' }), true;
      }
      // Scores are client-reported: bound them so a typo or a tampered client
      // cannot poison the board with absurd values.
      const score = Math.max(0, Math.min(Math.round(body.score), 1_000_000_000));
      const row = await db.submitScore(player.id, {
        game: body.game.slice(0, 32),
        mode: String(body.mode || 'default').slice(0, 32),
        score,
        duration: Number(body.duration) || 0,
        lowerIsBetter: !!body.lowerIsBetter,
      });
      json(res, 200, { ok: true, best: Number(row.score) });
      return true;
    }

    if (path === '/api/rank' && req.method === 'GET') {
      if (!player) return json(res, 401, { error: 'not_signed_in' }), true;
      const rank = await db.playerRank({
        game: url.searchParams.get('game'),
        mode: url.searchParams.get('mode') || 'all',
        period: url.searchParams.get('period') || 'all',
        playerId: player.id,
        lowerIsBetter: url.searchParams.get('lowerIsBetter') === 'true',
      });
      json(res, 200, rank ? { rank: Number(rank.rank), total: Number(rank.total), score: Number(rank.score) } : { rank: null });
      return true;
    }

    if (path === '/api/account/password' && req.method === 'POST') {
      if (!player) return json(res, 401, { error: 'not_signed_in' }), true;
      if (rateLimited(ip, 'auth')) return json(res, 429, { error: 'rate_limited' }), true;
      const { currentPassword, newPassword } = await readBody(req);
      const result = await db.changePassword(player.id, currentPassword, newPassword);
      if (result.error) return json(res, result.status || 400, { error: result.error }), true;
      json(res, 200, result);
      return true;
    }

    if (path === '/api/account' && req.method === 'DELETE') {
      if (!player) return json(res, 401, { error: 'not_signed_in' }), true;
      await db.deleteAccount(player.id);
      json(res, 200, { ok: true });
      return true;
    }

    json(res, 404, { error: 'unknown endpoint' });
    return true;
  } catch (err) {
    console.error('[api]', req.method, path, err.message);
    json(res, err.status || 500, { error: 'server_error', message: err.message });
    return true;
  }
}

module.exports = { handle };
