import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { initPool, closePool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { authRoutes } from '../../src/api/auth/routes.js';
import { createUser } from '../../src/core/auth/user-service.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/cloud_manager_test';

describe('auth API routes', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'integration-test-secret-32chars!!';
    process.env.JWT_EXPIRES_IN = '1h';

    initPool(TEST_DB_URL);
    await runMigrations(initPool(TEST_DB_URL));

    await createUser({
      username: 'testuser',
      email: 'test@example.com',
      password: 'Password123!',
      role: 'admin',
    }).catch(() => {}); // Ignore if already exists

    app = Fastify();
    app.register(authRoutes, { prefix: '/auth' });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await closePool();
  });

  it('POST /auth/login returns token for valid credentials', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username: 'testuser', password: 'Password123!' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.token).toBeDefined();
    expect(body.data.user.username).toBe('testuser');
  });

  it('POST /auth/login returns 401 for wrong password', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username: 'testuser', password: 'wrong' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('GET /auth/me returns current user with valid token', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username: 'testuser', password: 'Password123!' },
    });
    const { token } = loginRes.json().data;

    const meRes = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().data.username).toBe('testuser');
  });

  it('GET /auth/me returns 401 without token', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth/me' });
    expect(res.statusCode).toBe(401);
  });
});
