#!/usr/bin/env node
// Uses the PostgreSQL and Redis already installed on this computer (nothing is downloaded or installed).
//
//   node scripts/local/services.mjs start    first run: writes .local/.env and creates the "frage" database;
//                                            starts PostgreSQL / Redis if they are installed but not running
//   node scripts/local/services.mjs stop     stops only what "start" itself started; a PostgreSQL or Redis
//                                            that was already running (other projects) is left alone
//   node scripts/local/services.mjs reset    deletes the local Frage data: the "frage" database and the
//                                            Redis keys under REDIS_PREFIX (nothing else in your Redis)
//   node scripts/local/services.mjs status
//
// Settings live in .local/.env (git-ignored). Frage gets its own database, user and Redis key prefix,
// so it does not touch the data of other projects on the same PostgreSQL / Redis.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOCAL = path.join(ROOT, '.local');
const ENV_FILE = path.join(LOCAL, '.env');
const STATE_FILE = path.join(LOCAL, 'started.json');
const WIN = process.platform === 'win32';

// pg and ioredis come from the API's own dependencies (local-start runs pnpm install first).
const requireApi = createRequire(path.join(ROOT, 'apps', 'api', 'package.json'));
let deps;
function lib() {
  if (!deps) {
    try {
      const ioredis = requireApi('ioredis');
      deps = { Client: requireApi('pg').Client, Redis: ioredis.default ?? ioredis };
    } catch {
      fail('Packages are not installed yet. Run local-start.cmd (it runs pnpm install).');
    }
  }
  return deps;
}

const log = (msg) => console.log(`  ${msg}`);
class Fail extends Error {}
const fail = (msg) => {
  throw new Fail(msg);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// true when nothing listens on host:port (as opposed to "listening, but refused the login")
function portClosed(host, port) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port: Number(port) });
    const done = (closed) => {
      sock.destroy();
      resolve(closed);
    };
    sock.setTimeout(2000, () => done(true));
    sock.on('connect', () => done(false));
    sock.on('error', () => done(true));
  });
}

// ---------- prompts ----------
function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const tty = Boolean(process.stdin.isTTY);
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: tty });
    if (hidden && tty) {
      // Show the question, hide what is typed.
      rl._writeToOutput = (s) => {
        if (s.startsWith(question)) rl.output.write(question);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden && tty) process.stdout.write(os.EOL);
      resolve(answer.trim());
    });
  });
}

// ---------- .local/.env ----------
function readEnv() {
  const env = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}

async function ensureEnv() {
  if (fs.existsSync(ENV_FILE)) return readEnv();
  fs.mkdirSync(LOCAL, { recursive: true });
  console.log('');
  log('First run: which mobile number should be the admin in local tests?');
  const admin = (await ask('  Admin phone (press Enter for 09120000000): ')) || '09120000000';
  const lines = [
    '# Local development settings, written by local-start.cmd. Not committed to git.',
    'NODE_ENV=development',
    'PORT=4100',
    '# Your own PostgreSQL (default port 5432). Frage uses its own user and database "frage".',
    'DATABASE_URL=postgres://frage:frage@localhost:5432/frage',
    '# Your own Redis (default port 6379). Frage keys start with REDIS_PREFIX, other data is not touched.',
    'REDIS_URL=redis://localhost:6379/0',
    'REDIS_PREFIX=frage-local:',
    `ADMIN_PHONE=${admin}`,
    'WEB_ORIGIN=http://localhost:3100',
    'COOKIE_SECURE=false',
    '# No SMS locally: the 4-digit login code is printed in the "Frage API" window.',
    'KAVENEGAR_API_KEY=',
    'ANTHROPIC_API_KEY=',
    '',
  ];
  fs.writeFileSync(ENV_FILE, lines.join(os.EOL));
  log('saved .local\\.env (edit it if your PostgreSQL or Redis use other ports)');
  return readEnv();
}

// ---------- what this script started (so stop leaves everything else alone) ----------
const readState = () => (fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {});
const writeState = (s) => fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));

// ---------- Windows services ----------
function findServices(pattern) {
  if (!WIN) return [];
  let out = '';
  try {
    out = execFileSync('sc', ['query', 'type=', 'service', 'state=', 'all'], { encoding: 'utf8' });
  } catch {
    return [];
  }
  const found = [];
  for (const block of out.split(/\r?\n\s*\r?\n/)) {
    const name = block.match(/SERVICE_NAME:\s*(.+)/)?.[1]?.trim();
    const display = block.match(/DISPLAY_NAME:\s*(.+)/)?.[1]?.trim() ?? '';
    const running = /STATE\s*:\s*\d+\s+RUNNING/.test(block);
    if (name && (pattern.test(name) || pattern.test(display))) found.push({ name, display, running });
  }
  return found;
}

function startService(svc) {
  log(`starting Windows service "${svc.display || svc.name}"...`);
  try {
    execFileSync('net', ['start', svc.name], { stdio: 'pipe' });
    return true;
  } catch (e) {
    const msg = `${e.stdout || ''}${e.stderr || ''}`.trim();
    if (/error 5\b|denied/i.test(msg)) {
      log(`[!] Windows needs administrator rights to start "${svc.name}".`);
      log('    Start it in Services (Win+R, services.msc) or run local-start.cmd as administrator.');
    } else {
      log(`[!] could not start "${svc.name}": ${msg.split(/\r?\n/)[0] || e.message}`);
    }
    return false;
  }
}

function stopService(name) {
  try {
    execFileSync('net', ['stop', name], { stdio: 'pipe' });
    log(`ok: stopped Windows service "${name}"`);
  } catch {
    log(`[!] could not stop service "${name}" (administrator rights needed); it keeps running`);
  }
}

function onPath(cmd) {
  try {
    execFileSync(WIN ? 'where' : 'which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// ---------- PostgreSQL ----------
const PG_AUTH_OR_MISSING = ['28P01', '28000', '3D000']; // bad password / no such role / no such database
const quoteIdent = (s) => `"${s.replace(/"/g, '""')}"`;
const quoteLit = (s) => `'${s.replace(/'/g, "''")}'`;

function pgParts(url) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 5432),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.slice(1)),
  };
}

async function pgTry(parts) {
  const client = new (lib().Client)({ ...parts, connectionTimeoutMillis: 5000 });
  client.on('error', () => {});
  try {
    await client.connect();
    return { client };
  } catch (e) {
    await client.end().catch(() => {});
    return { error: e };
  }
}

async function pgAdminSetup(db) {
  console.log('');
  log(`One-time setup: Frage needs its own PostgreSQL user "${db.user}" and database "${db.database}".`);
  log('To create them, enter your PostgreSQL admin login (used once, not saved).');
  const user = process.env.PG_ADMIN_USER || (await ask('  PostgreSQL admin user (press Enter for postgres): ')) || 'postgres';
  const password = process.env.PG_ADMIN_PASSWORD ?? (await ask(`  Password of "${user}": `, { hidden: true }));
  const { client, error } = await pgTry({ ...db, user, password, database: 'postgres' });
  if (error) fail(`Could not log in to PostgreSQL as "${user}": ${error.message}`);
  try {
    const role = await client.query('select 1 from pg_roles where rolname = $1', [db.user]);
    const verb = role.rowCount ? 'alter' : 'create';
    await client.query(`${verb} role ${quoteIdent(db.user)} with login createdb password ${quoteLit(db.password)}`);
    const exists = await client.query('select 1 from pg_database where datname = $1', [db.database]);
    if (!exists.rowCount) await client.query(`create database ${quoteIdent(db.database)} owner ${quoteIdent(db.user)}`);
    log(`ok: user "${db.user}" and database "${db.database}" are ready`);
  } finally {
    await client.end();
  }
}

async function createOwnDatabase(db) {
  // The frage user has CREATEDB, so it can create its database again (after a reset) without the admin password.
  const { client, error } = await pgTry({ ...db, database: 'postgres' });
  if (error) return false;
  try {
    await client.query(`create database ${quoteIdent(db.database)}`);
    log(`ok: database "${db.database}" created`);
    return true;
  } catch {
    return false;
  } finally {
    await client.end();
  }
}

async function startPostgres(env, state) {
  const db = pgParts(env.DATABASE_URL);
  const where = `${db.host}:${db.port}`;
  let r = await pgTry(db);
  const down = async () => r.error && (await portClosed(db.host, db.port));

  if (await down()) {
    const services = findServices(/postgres/i);
    const stopped = services.find((s) => !s.running);
    if (stopped && startService(stopped)) {
      state.pgService = stopped.name;
      for (let i = 0; i < 30 && (await down()); i++) {
        await sleep(1000);
        r = await pgTry(db);
      }
    }
    if (await down()) {
      const list = services.map((s) => `${s.name} (${s.running ? 'running' : 'stopped'})`).join(', ');
      fail(
        `PostgreSQL is not answering on ${where}.\n` +
          (list ? `    Windows services found: ${list}.\n` : '') +
          '    Start your PostgreSQL, or if it uses another port change DATABASE_URL in .local\\.env.',
      );
    }
  }

  if (r.error?.code === '3D000' && (await createOwnDatabase(db))) r = await pgTry(db);
  if (r.error && PG_AUTH_OR_MISSING.includes(r.error.code)) {
    await pgAdminSetup(db);
    r = await pgTry(db);
  }
  if (r.error) fail(`Could not connect to PostgreSQL (${where}): ${r.error.message}`);

  const { rows } = await r.client.query('show server_version_num');
  await r.client.end();
  const major = Math.floor(Number(rows[0].server_version_num) / 10000);
  if (major < 13) fail(`PostgreSQL ${major} is too old. Frage needs PostgreSQL 13 or newer.`);
  log(`ok: PostgreSQL ${major} on ${where}, database "${db.database}"`);
}

async function resetPostgres(env) {
  const db = pgParts(env.DATABASE_URL);
  const { client, error } = await pgTry({ ...db, database: 'postgres' });
  if (error) return log(`[!] could not reach PostgreSQL to delete "${db.database}": ${error.message}`);
  try {
    const name = quoteIdent(db.database);
    // WITH (FORCE) needs PostgreSQL 13+; the API is already stopped, so the plain form is the fallback.
    await client
      .query(`drop database if exists ${name} with (force)`)
      .catch(() => client.query(`drop database if exists ${name}`));
    log(`ok: database "${db.database}" deleted (created again with fresh words and questions on the next start)`);
  } catch (e) {
    log(`[!] could not delete database "${db.database}": ${e.message}`);
  } finally {
    await client.end();
  }
}

// ---------- Redis ----------
async function redisTry(url) {
  const redis = new (lib().Redis)(url, {
    lazyConnect: true,
    connectTimeout: 3000,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
    enableOfflineQueue: false,
  });
  redis.on('error', () => {});
  try {
    await redis.connect();
    await redis.ping();
    return { redis };
  } catch (error) {
    redis.disconnect();
    return { error };
  }
}

async function waitRedis(url, seconds) {
  let r = { error: new Error('timeout') };
  for (let i = 0; i < seconds * 2 && r.error; i++) {
    await sleep(500);
    r = await redisTry(url);
  }
  return r;
}

function spawnDetached(cmd, args, opts = {}) {
  const child = spawn(cmd, args, { detached: true, windowsHide: true, ...opts });
  child.on('error', () => {});
  child.unref();
}

async function startRedis(env, state) {
  const url = env.REDIS_URL;
  const u = new URL(url);
  const port = u.port || '6379';
  const where = `${u.hostname}:${port}`;
  let r = await redisTry(url);

  if (r.error && (await portClosed(u.hostname, port))) {
    const service = findServices(/redis|memurai/i).find((s) => !s.running);
    if (service && startService(service)) {
      state.redisService = service.name;
      r = await waitRedis(url, 10);
    } else if (onPath('redis-server')) {
      log('starting redis-server...');
      const dir = path.join(LOCAL, 'redis');
      fs.mkdirSync(dir, { recursive: true });
      const out = fs.openSync(path.join(LOCAL, 'redis.log'), 'a');
      // --dir . (cwd is the data folder): older Redis does not quote config values, so paths with spaces break.
      spawnDetached('redis-server', ['--port', port, '--bind', '127.0.0.1', '--dir', '.'], {
        cwd: dir,
        stdio: ['ignore', out, out],
        shell: WIN, // on Windows redis-server can be a .cmd shim
      });
      state.redisSpawned = true;
      r = await waitRedis(url, 10);
    } else if (WIN && onPath('wsl')) {
      let inWsl = false;
      try {
        execFileSync('wsl', ['-e', 'sh', '-c', 'command -v redis-server'], { stdio: 'ignore', timeout: 30000 });
        inWsl = true;
      } catch {
        /* no Redis inside WSL */
      }
      if (inWsl) {
        log('starting redis-server in WSL...');
        spawnDetached('wsl', ['-e', 'redis-server', '--port', port], { stdio: 'ignore' });
        state.redisSpawned = true;
        r = await waitRedis(url, 20);
      }
    }
  }
  if (r.error) {
    fail(
      `Redis is not answering on ${where} (${r.error.message}).\n` +
        '    Start your Redis (or Memurai), or if it uses another port change REDIS_URL in .local\\.env.',
    );
  }
  const info = await r.redis.info('server');
  r.redis.disconnect();
  const version = info.match(/redis_version:([\d.]+)/)?.[1] ?? '0';
  if (Number(version.split('.')[0]) < 5) fail(`Redis ${version} is too old. Frage needs Redis 5 or newer (or Memurai).`);
  log(`ok: Redis ${version} on ${where} (Frage keys start with "${env.REDIS_PREFIX}")`);
}

async function resetRedis(env) {
  const prefix = env.REDIS_PREFIX;
  if (!prefix) return log('[!] REDIS_PREFIX is empty, so no Redis keys were deleted');
  const { redis, error } = await redisTry(env.REDIS_URL);
  if (error) return log(`[!] could not reach Redis to delete the Frage keys: ${error.message}`);
  let cursor = '0';
  let count = 0;
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 500);
    cursor = next;
    if (keys.length) count += await redis.del(...keys);
  } while (cursor !== '0');
  redis.disconnect();
  log(`ok: ${count} Frage keys deleted from Redis (other keys untouched)`);
}

// ---------- commands ----------
const commands = {
  async start() {
    const env = await ensureEnv();
    const state = readState();
    try {
      await startPostgres(env, state);
      await startRedis(env, state);
    } finally {
      writeState(state);
    }
  },
  async stop() {
    if (!fs.existsSync(ENV_FILE)) return;
    const env = readEnv();
    const state = readState();
    if (state.redisSpawned) {
      const { redis } = await redisTry(env.REDIS_URL);
      if (redis) {
        await redis.call('SHUTDOWN', 'SAVE').catch(() => {});
        redis.disconnect();
        log('ok: Redis stopped');
      }
    }
    if (state.redisService) stopService(state.redisService);
    if (state.pgService) stopService(state.pgService);
    if (!state.redisSpawned && !state.redisService && !state.pgService) {
      log('PostgreSQL and Redis were already running before Frage started, so they stay on.');
    }
    fs.rmSync(STATE_FILE, { force: true });
  },
  async reset() {
    if (!fs.existsSync(ENV_FILE)) return log('nothing to reset');
    const env = readEnv();
    await resetPostgres(env);
    await resetRedis(env);
    await commands.stop();
  },
  async status() {
    if (!fs.existsSync(ENV_FILE)) return log('not set up yet: run local-start.cmd');
    const env = readEnv();
    const pg = await pgTry(pgParts(env.DATABASE_URL));
    if (pg.client) await pg.client.end();
    const rd = await redisTry(env.REDIS_URL);
    if (rd.redis) rd.redis.disconnect();
    log(`PostgreSQL: ${pg.client ? 'ok' : `not reachable (${pg.error.message})`}`);
    log(`Redis:      ${rd.redis ? 'ok' : `not reachable (${rd.error.message})`}`);
  },
};

const cmd = process.argv[2];
if (!commands[cmd]) {
  console.error('usage: node scripts/local/services.mjs start|stop|reset|status');
  process.exit(2);
}
try {
  await commands[cmd]();
  process.exit(0);
} catch (e) {
  console.error(`  [x] ${e instanceof Fail ? e.message : e.stack || e}`);
  process.exit(1);
}
