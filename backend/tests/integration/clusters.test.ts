import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { initPool, closePool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { clusterRoutes } from '../../src/api/clusters/routes.js';
import { authRoutes } from '../../src/api/auth/routes.js';
import { createUser } from '../../src/core/auth/user-service.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/cloud_manager_test';

// Mock the ProxmoxClient to avoid real network calls
vi.mock('../../src/core/proxmox/client.js', () => ({
  ProxmoxClient: vi.fn().mockImplementation(() => ({
    get: vi.fn().mockResolvedValue({ version: '8.2.4', release: '4', repoid: 'abc' }),
  })),
}));

vi.mock('../../src/core/proxmox/cluster-manager.js', () => ({
  clusterManager: {
    register: vi.fn(),
    remove: vi.fn(),
    has: vi.fn().mockReturnValue(true),
    withFailover: vi.fn(),
  },
}));

describe('cluster API routes', () => {
  let app: FastifyInstance;
  let adminToken: string;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'integration-test-secret-32chars!!';
    process.env.JWT_EXPIRES_IN = '1h';

    initPool(TEST_DB_URL);
    await runMigrations(initPool(TEST_DB_URL));

    await createUser({ username: 'cluster-admin', email: 'cadmin@example.com', password: 'Pass123!', role: 'admin' }).catch(() => {});

    app = Fastify();
    app.register(authRoutes, { prefix: '/auth' });
    app.register(clusterRoutes, { prefix: '/clusters' });
    await app.ready();

    const loginRes = await app.inject({
      method: 'POST', url: '/auth/login',
      payload: { username: 'cluster-admin', password: 'Pass123!' },
    });
    adminToken = loginRes.json().data.token;
  });

  afterAll(async () => {
    await app.close();
    await closePool();
  });

  it('GET /clusters returns 200 and array', async () => {
    const res = await app.inject({
      method: 'GET', url: '/clusters',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json().data)).toBe(true);
  });

  it('POST /clusters creates a cluster', async () => {
    const res = await app.inject({
      method: 'POST', url: '/clusters',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: `test-cluster-${Date.now()}`,
        endpoints: [{ host: '192.168.1.10', port: 8006 }],
        apiTokenId: 'root@pam!token',
        apiTokenSecret: 'secret-uuid',
        tlsVerify: false,
      },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().data.id).toBeDefined();
  });

  it('GET /clusters/:id returns cluster detail', async () => {
    const createRes = await app.inject({
      method: 'POST', url: '/clusters',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: `cluster-detail-${Date.now()}`,
        endpoints: [{ host: '192.168.1.11', port: 8006 }],
        apiTokenId: 'root@pam!token',
        apiTokenSecret: 'secret',
        tlsVerify: false,
      },
    });
    const clusterId = createRes.json().data.id;

    const res = await app.inject({
      method: 'GET', url: `/clusters/${clusterId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.id).toBe(clusterId);
  });

  it('DELETE /clusters/:id removes a cluster', async () => {
    const createRes = await app.inject({
      method: 'POST', url: '/clusters',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: `cluster-delete-${Date.now()}`,
        endpoints: [{ host: '192.168.1.12', port: 8006 }],
        apiTokenId: 'root@pam!token',
        apiTokenSecret: 'secret',
        tlsVerify: false,
      },
    });
    const clusterId = createRes.json().data.id;

    const delRes = await app.inject({
      method: 'DELETE', url: `/clusters/${clusterId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(delRes.statusCode).toBe(204);
  });

  it('GET /clusters/:id returns 404 for unknown cluster', async () => {
    const res = await app.inject({
      method: 'GET', url: '/clusters/00000000-0000-0000-0000-000000000000',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(404);
  });
});
