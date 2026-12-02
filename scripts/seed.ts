import fs from 'node:fs';
import path from 'node:path';
import { ensureDatabaseBootstrapped } from '../src/lib/db/bootstrap';

function loadEnvLocal(): void {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

async function main(): Promise<void> {
  loadEnvLocal();
  console.log('[db:seed] Menjalankan migrasi & seed awal Neon PostgreSQL...');
  await ensureDatabaseBootstrapped();
  console.log('[db:seed] Selesai! 33 tabel, akun Owner, Cabang Utama, dan PIN siap digunakan.');
  process.exit(0);
}

main().catch((err) => {
  console.error('[db:seed] Gagal:', err instanceof Error ? err.message : err);
  process.exit(1);
});
