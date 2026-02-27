import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { initPool, closePool, queryOne, queryMany, execute } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/cloud_manager_test';

describe('database pool', () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = initPool(TEST_DB_URL);
    await runMigrations(pool);
  });

  afterAll(async () => {
    await closePool();
  });

  it('executes a simple query', async () => {
    const row = await queryOne<{ result: number }>('SELECT 1 AS result');
    expect(row?.result).toBe(1);
  });

  it('queryMany returns array', async () => {
    const rows = await queryMany<{ result: number }>('SELECT generate_series(1,3) AS result');
    expect(rows).toHaveLength(3);
  });

  it('execute returns affected row count', async () => {
    const count = await execute("SELECT 1 WHERE false");
    expect(count).toBe(0);
  });
});

describe('migration runner', () => {
  it('is idempotent — re-running does not throw', async () => {
    const pool = initPool(TEST_DB_URL);
    await expect(runMigrations(pool)).resolves.not.toThrow();
    await closePool();
  });
});
