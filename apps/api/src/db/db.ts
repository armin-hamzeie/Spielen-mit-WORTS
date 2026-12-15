import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { resolve } from 'node:path';
import { config } from '../config';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;
export const DB = Symbol('DB');

export function createDb() {
  const pool = new Pool({ connectionString: config.databaseUrl, max: 10, keepAlive: true, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 });
  // An idle connection that drops (database restart, network blip) must not crash the whole API:
  // the pool discards it and opens a fresh one on the next query.
  pool.on('error', (err) => new Logger('Database').warn(`idle connection lost: ${err.message}`));
  return { pool, db: drizzle(pool, { schema }) };
}

export async function runMigrations(db: Db) {
  await migrate(db, { migrationsFolder: resolve(__dirname, '../../drizzle') });
}
