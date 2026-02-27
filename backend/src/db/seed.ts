/**
 * Seed script — crea l'utente admin di default se non esiste.
 * Esegui con: npm run db:seed --workspace=backend
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { initPool, closePool, execute, queryOne } from './pool.js';

const DEFAULT_ADMIN = {
  username: 'admin',
  email: 'admin@cloud-manager.local',
  password: 'admin123',
  role: 'admin',
} as const;

async function seed(): Promise<void> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) throw new Error('DATABASE_URL is required');

  const pool = initPool(dbUrl);

  const existing = await queryOne<{ id: string }>(
    'SELECT id FROM users WHERE username = $1',
    [DEFAULT_ADMIN.username],
  );

  if (existing) {
    console.info(`[seed] User '${DEFAULT_ADMIN.username}' already exists — skipping.`);
  } else {
    const hash = await bcrypt.hash(DEFAULT_ADMIN.password, 12);
    await execute(
      `INSERT INTO users (username, email, password_hash, role, auth_provider)
       VALUES ($1, $2, $3, $4, 'local')`,
      [DEFAULT_ADMIN.username, DEFAULT_ADMIN.email, hash, DEFAULT_ADMIN.role],
    );
    console.info(`[seed] Created admin user: ${DEFAULT_ADMIN.username} / ${DEFAULT_ADMIN.password}`);
  }

  await closePool();
}

seed().catch((err) => {
  console.error('[seed] Error:', err);
  process.exit(1);
});
