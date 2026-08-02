'use strict';

/**
 * Postgres access: accounts, cloud saves and leaderboards.
 *
 * Passwords are hashed with scrypt from node's own crypto — no extra
 * dependency, and a memory-hard KDF rather than a bare digest. Sessions are
 * opaque random tokens stored hashed, so a database leak cannot be replayed.
 *
 * Everything degrades to "offline" when DATABASE_URL is absent, so the app
 * still runs locally and on any host without a database attached.
 */

const { Pool } = require('pg');
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);

const CONNECTION = process.env.DATABASE_URL || '';
const SESSION_DAYS = 90;

let pool = null;
let ready = false;
let lastError = null;

if (CONNECTION) {
  pool = new Pool({
    connectionString: CONNECTION,
    max: 8,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
    // Railway's private network needs no TLS; a public URL does.
    ssl: /railway\.internal|localhost|127\.0\.0\.1/.test(CONNECTION) ? false : { rejectUnauthorized: false },
  });
  pool.on('error', (err) => { lastError = err.message; console.error('[db] pool error', err.message); });
}

const SCHEMA = `
create table if not exists players (
  id            uuid primary key,
  username      text        not null,
  username_key  text        not null unique,      -- lower-cased, for lookups
  password_hash text        not null,
  display_name  text        not null default 'Player One',
  avatar        text        not null default '👾',
  level         integer     not null default 1,
  save          jsonb       not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  last_login    timestamptz
);

create table if not exists sessions (
  token_hash text primary key,
  player_id  uuid        not null references players(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_player_idx on sessions (player_id);

create table if not exists scores (
  id              bigserial primary key,
  player_id       uuid        not null references players(id) on delete cascade,
  game            text        not null,
  mode            text        not null default 'default',
  score           bigint      not null,
  duration        integer     not null default 0,
  lower_is_better boolean     not null default false,
  created_at      timestamptz not null default now()
);

create index if not exists scores_game_score_idx on scores (game, score desc);
create index if not exists scores_game_time_idx  on scores (game, created_at desc);
-- One row per player per game+mode: the board ranks people, not every run.
create unique index if not exists scores_best_idx on scores (player_id, game, mode);
`;

let lastAttempt = 0;
let attempting = null;
const RETRY_AFTER_MS = 15_000;

async function connect() {
  try {
    await pool.query(SCHEMA);
    await pool.query('delete from sessions where expires_at < now()');
    ready = true;
    lastError = null;
    console.log('[db] schema ready');
  } catch (err) {
    lastError = err.message;
    console.error('[db] init failed:', err.message);
    ready = false;
  }
  return ready;
}

/**
 * Postgres is not always accepting connections at the instant a new container
 * boots. A single attempt at startup meant one unlucky deploy left the process
 * permanently "offline" — accounts and leaderboards dead until someone
 * redeployed — so keep trying, and let requests trigger a retry too.
 */
async function init(retries = 6) {
  if (!pool) {
    console.log('[db] no DATABASE_URL — running without cloud features');
    return false;
  }
  for (let attempt = 0; attempt <= retries; attempt++) {
    lastAttempt = Date.now();
    if (await connect()) return true;
    if (attempt === retries) break;
    const delay = Math.min(1000 * 2 ** attempt, 20_000);
    console.log(`[db] retrying in ${Math.round(delay / 1000)}s (attempt ${attempt + 2}/${retries + 1})`);
    await new Promise((r) => setTimeout(r, delay));
  }
  return false;
}

/**
 * Called before serving an API request: reconnects in the background if the
 * pool went away, without making the caller wait on a dead database.
 */
async function ensureReady() {
  if (ready || !pool) return ready;
  if (attempting) return attempting;
  if (Date.now() - lastAttempt < RETRY_AFTER_MS) return false;
  lastAttempt = Date.now();
  attempting = connect().finally(() => { attempting = null; });
  return attempting;
}

const isReady = () => ready;
const status = () => ({ configured: !!CONNECTION, ready, error: lastError });

/* ------------------------------------------------------------------ *
 * Password hashing                                                    *
 * ------------------------------------------------------------------ */

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  try {
    const [scheme, saltB64, keyB64] = String(stored).split('$');
    if (scheme !== 'scrypt') return false;
    const salt = Buffer.from(saltB64, 'base64');
    const expected = Buffer.from(keyB64, 'base64');
    const actual = await scrypt(password, salt, expected.length);
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

const tokenHash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

/* ------------------------------------------------------------------ *
 * Validation                                                          *
 * ------------------------------------------------------------------ */

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

function validateCredentials(username, password) {
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    return 'Username must be 3-20 characters: letters, numbers or underscores.';
  }
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  if (password.length > 200) return 'Password is too long.';
  return null;
}

/* ------------------------------------------------------------------ *
 * Accounts                                                            *
 * ------------------------------------------------------------------ */

const publicPlayer = (row) => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  avatar: row.avatar,
  level: row.level,
  createdAt: row.created_at,
});

async function register(username, password) {
  const invalid = validateCredentials(username, password);
  if (invalid) return { error: invalid, status: 400 };

  const key = username.toLowerCase();
  const { rows: existing } = await pool.query('select 1 from players where username_key = $1', [key]);
  if (existing.length) return { error: 'That username is taken.', status: 409 };

  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  const { rows } = await pool.query(
    `insert into players (id, username, username_key, password_hash, display_name)
     values ($1, $2, $3, $4, $2) returning *`,
    [id, username, key, passwordHash]
  );
  const token = await createSession(id);
  return { player: publicPlayer(rows[0]), token };
}

async function login(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') {
    return { error: 'Username and password are required.', status: 400 };
  }
  const { rows } = await pool.query('select * from players where username_key = $1', [username.toLowerCase()]);
  const row = rows[0];
  // Hash regardless so a missing user and a wrong password take the same time.
  const ok = row
    ? await verifyPassword(password, row.password_hash)
    : await verifyPassword(password, await hashPassword('placeholder'));
  if (!row || !ok) return { error: 'Wrong username or password.', status: 401 };

  await pool.query('update players set last_login = now() where id = $1', [row.id]);
  const token = await createSession(row.id);
  return { player: publicPlayer(row), token };
}

async function createSession(playerId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(
    `insert into sessions (token_hash, player_id, expires_at)
     values ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [tokenHash(token), playerId]
  );
  return token;
}

async function sessionPlayer(token) {
  if (!token) return null;
  const { rows } = await pool.query(
    `select p.* from sessions s join players p on p.id = s.player_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [tokenHash(token)]
  );
  return rows[0] || null;
}

async function logout(token) {
  if (!token) return;
  await pool.query('delete from sessions where token_hash = $1', [tokenHash(token)]);
}

async function changePassword(playerId, currentPassword, newPassword) {
  const invalid = validateCredentials('valid_name', newPassword);
  if (invalid) return { error: invalid, status: 400 };
  const { rows } = await pool.query('select password_hash from players where id = $1', [playerId]);
  if (!rows[0] || !(await verifyPassword(currentPassword, rows[0].password_hash))) {
    return { error: 'Current password is wrong.', status: 401 };
  }
  await pool.query('update players set password_hash = $2 where id = $1', [playerId, await hashPassword(newPassword)]);
  // Signing out other devices is the point of changing a password.
  await pool.query('delete from sessions where player_id = $1', [playerId]);
  return { ok: true, token: await createSession(playerId) };
}

async function deleteAccount(playerId) {
  await pool.query('delete from players where id = $1', [playerId]);
}

/* ------------------------------------------------------------------ *
 * Saves                                                               *
 * ------------------------------------------------------------------ */

async function loadSave(playerId) {
  const { rows } = await pool.query('select save, updated_at from players where id = $1', [playerId]);
  return rows[0] || null;
}

async function storeSave(playerId, save, meta = {}) {
  await pool.query(
    `update players
        set save = $2,
            display_name = coalesce($3, display_name),
            avatar = coalesce($4, avatar),
            level = coalesce($5, level),
            updated_at = now()
      where id = $1`,
    [playerId, save, meta.displayName ?? null, meta.avatar ?? null, meta.level ?? null]
  );
}

/* ------------------------------------------------------------------ *
 * Scores and leaderboards                                             *
 * ------------------------------------------------------------------ */

async function submitScore(playerId, { game, mode, score, duration, lowerIsBetter }) {
  const { rows } = await pool.query(
    `insert into scores (player_id, game, mode, score, duration, lower_is_better)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (player_id, game, mode) do update
        set score = case when excluded.lower_is_better
                         then least(scores.score, excluded.score)
                         else greatest(scores.score, excluded.score) end,
            duration = excluded.duration,
            created_at = case
              when (excluded.lower_is_better and excluded.score < scores.score)
                or (not excluded.lower_is_better and excluded.score > scores.score)
              then now() else scores.created_at end
     returning score`,
    [playerId, game, mode || 'default', Math.round(score), Math.round(duration || 0), !!lowerIsBetter]
  );
  return rows[0];
}

const PERIOD_SQL = {
  all: '',
  daily: "and s.created_at > now() - interval '1 day'",
  weekly: "and s.created_at > now() - interval '7 days'",
  monthly: "and s.created_at > now() - interval '30 days'",
};

async function leaderboard({ game, mode, period = 'all', limit = 50, lowerIsBetter = false }) {
  const where = PERIOD_SQL[period] ?? '';
  const useMode = mode && mode !== 'all';
  const params = useMode ? [game, mode] : [game];
  const { rows } = await pool.query(
    `select p.id as player_id, p.username, p.display_name, p.avatar, p.level,
            s.score, s.mode, s.created_at
       from scores s join players p on p.id = s.player_id
      where s.game = $1 ${useMode ? 'and s.mode = $2' : ''} ${where}
      order by s.score ${lowerIsBetter ? 'asc' : 'desc'}, s.created_at asc
      limit ${Math.min(Number(limit) || 50, 200)}`,
    params
  );
  return rows;
}

async function playerRank({ game, mode, period = 'all', playerId, lowerIsBetter = false }) {
  const where = PERIOD_SQL[period] ?? '';
  const useMode = mode && mode !== 'all';
  const modeClause = useMode ? 'and s.mode = $2' : '';
  const playerParam = useMode ? '$3' : '$2';
  const params = useMode ? [game, mode, playerId] : [game, playerId];
  const cmp = lowerIsBetter ? '<' : '>';

  const { rows } = await pool.query(
    `with me as (
        select score from scores s
         where s.game = $1 ${modeClause} and s.player_id = ${playerParam}
         order by score ${lowerIsBetter ? 'asc' : 'desc'} limit 1
      )
      select (select count(*) + 1 from scores s, me
               where s.game = $1 ${modeClause} ${where} and s.score ${cmp} me.score) as rank,
             (select count(*) from scores s
               where s.game = $1 ${modeClause} ${where}) as total,
             (select score from me) as score`,
    params
  );
  const row = rows[0];
  return row && row.score !== null ? row : null;
}

async function globalBoard(limit = 50) {
  const { rows } = await pool.query(
    `select p.id as player_id, p.username, p.display_name, p.avatar, p.level,
            count(distinct s.game) as games,
            coalesce(sum(s.score) filter (where not s.lower_is_better), 0) as total
       from players p join scores s on s.player_id = p.id
      group by p.id
      order by total desc
      limit ${Math.min(Number(limit) || 50, 200)}`
  );
  return rows;
}

module.exports = {
  init, isReady, ensureReady, status, pool,
  register, login, logout, sessionPlayer, changePassword, deleteAccount, publicPlayer,
  loadSave, storeSave,
  submitScore, leaderboard, playerRank, globalBoard,
};
