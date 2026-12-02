import { neonConfig, Pool } from '@neondatabase/serverless';
import { drizzle, type NeonDatabase } from 'drizzle-orm/neon-serverless';
import ws from 'ws';
import * as schema from '@drizzle/schema';

export type AppDatabase = NeonDatabase<typeof schema>;

let cachedPool: Pool | null = null;
let cachedDb: AppDatabase | null = null;
let cachedUrl: string | null = null;

export function getDatabaseUrl(): string {
  const url = (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    ''
  ).trim();

  if (!url) {
    throw new Error(
      'DATABASE_URL atau POSTGRES_URL belum diatur. Hubungkan Neon PostgreSQL di Vercel atau isi di .env.local.'
    );
  }
  return url;
}

/**
 * Lazy-initialized Neon WebSocket Pool for full PostgreSQL ACID transactions
 * (`db.transaction` + `SELECT ... FOR UPDATE`). Safe during `next build`.
 */
export function getPool(): Pool {
  const url = getDatabaseUrl();
  if (!cachedPool || cachedUrl !== url) {
    if (typeof WebSocket === 'undefined') {
      neonConfig.webSocketConstructor = ws;
    }
    cachedPool = new Pool({ connectionString: url });
    cachedDb = drizzle(cachedPool, { schema });
    cachedUrl = url;
  }
  return cachedPool;
}

export function getDb(): AppDatabase {
  getPool();
  if (!cachedDb) {
    throw new Error('Gagal menginisialisasi koneksi Drizzle ORM.');
  }
  return cachedDb;
}
