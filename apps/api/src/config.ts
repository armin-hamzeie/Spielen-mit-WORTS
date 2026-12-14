import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Minimal .env loader (no extra dependency). Real env vars win.
const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
}

const env = (k: string, d = '') => process.env[k] ?? d;

export const config = {
  isProd: env('NODE_ENV') === 'production',
  port: Number(env('PORT', '4100')),
  databaseUrl: env('DATABASE_URL', 'postgres://worts:worts@localhost:5432/worts'),
  redisUrl: env('REDIS_URL', 'redis://localhost:6379/0'),
  redisPrefix: env('REDIS_PREFIX', 'worts:'),
  /** The single admin's mobile number (set on the server only) */
  adminPhone: env('ADMIN_PHONE'),
  webOrigin: env('WEB_ORIGIN', 'http://localhost:3100')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  cookieSecure: env('COOKIE_SECURE', 'false') === 'true',
  trustProxy: env('TRUST_PROXY', 'loopback, linklocal, uniquelocal'),
  kavenegarKey: env('KAVENEGAR_API_KEY'),
  kavenegarTemplate: env('KAVENEGAR_TEMPLATE'),
  kavenegarSender: env('KAVENEGAR_SENDER'),
  anthropicKey: env('ANTHROPIC_API_KEY'),
  /** Optional: Web Push keys. When empty they are generated once and stored in the database. */
  vapidPublicKey: env('VAPID_PUBLIC_KEY'),
  vapidPrivateKey: env('VAPID_PRIVATE_KEY'),
  vapidSubject: env('VAPID_SUBJECT', 'mailto:admin@localhost'),
  sessionTtlSec: 10 * 24 * 60 * 60,
  sessionCookie: 'worts_sid',
};
