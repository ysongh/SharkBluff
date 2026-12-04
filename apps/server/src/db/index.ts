import path from 'node:path';

export { ConfigError, describeDb, detectDbMode, parseDbConfig, type DbConfig, type DbMode } from '../config.ts';
export * from './migrate.ts';
export * from './pool.ts';

/** Repo-level supabase/migrations directory. */
export const MIGRATIONS_DIR = path.resolve(import.meta.dirname, '../../../../supabase/migrations');
