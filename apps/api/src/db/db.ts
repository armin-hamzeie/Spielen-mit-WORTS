import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { resolve } from 'node:path';
import { config } from '../config';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;
export const DB = Symbol('DB');

export function createDb() {
  const pool = new Pool({ connectionString: config.databaseUrl, max: 10 });
  return { pool, db: drizzle(pool, { schema }) };
}

export async function runMigrations(db: Db) {
  await migrate(db, { migrationsFolder: resolve(__dirname, '../../drizzle') });
}
