import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { initPool, closePool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { authRoutes } from '../../src/api/auth/routes.js';
import { clusterRoutes } from '../../src/api/clusters/routes.js';
import { inventoryRoutes } from '../../src/api/inventory/routes.js';
import { createUser } from '../../src/core/auth/user-service.js';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/cloud_manager_test';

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

describe('inventory API routes', () => {
  let app: FastifyInstance;
  let adminToken: string;
  let clusterId: string;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'integration-test-secret-32chars!!';
    process.env.JWT_EXPIRES_IN = '1h';

    initPool(TEST_DB_URL);
    await runMigrations(initPool(TEST_DB_URL));

    await createUser({
      username: 'inv-admin',
      email: 'inv@example.com',
      password: 'Pass123!',
      role: 'admin',
    }).catch(() => {});

    app = Fastify();
    app.register(authRoutes, { prefix: '/auth' });
    app.register(clusterRoutes, { prefix: '/clusters' });
    app.register(inventoryRoutes, { prefix: '/inventory' });
    await app.ready();

    // Login
    const loginRes = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username: 'inv-admin', password: 'Pass123!' },
    });
    adminToken = loginRes.json().data.token;

    // Create a cluster to use as foreign key
    const clusterRes = await app.inject({
      method: 'POST',
      url: '/clusters',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: `inv-test-cluster-${Date.now()}`,
        endpoints: [{ host: '10.0.0.1', port: 8006 }],
        apiTokenId: 'root@pam!test',
        apiTokenSecret: 'secret',
        tlsVerify: false,
      },
    });
    clusterId = clusterRes.json().data?.id;
  });

  afterAll(async () => {
    await app.close();
    closePool();
  });

  it('lists folders — empty initially', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/inventory/${clusterId}/folders`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual([]);
  });

  it('creates a root folder', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/inventory/${clusterId}/folders`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: 'Production' },
    });
    expect(res.statusCode).toBe(201);
    const folder = res.json().data;
    expect(folder.name).toBe('Production');
    expect(folder.parentId).toBeNull();
    expect(folder.clusterId).toBe(clusterId);
  });

  it('creates a subfolder', async () => {
    // Get the parent folder id
    const listRes = await app.inject({
      method: 'GET',
      url: `/inventory/${clusterId}/folders`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const parentId: string = listRes.json().data[0].id;

    const res = await app.inject({
      method: 'POST',
      url: `/inventory/${clusterId}/folders`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: 'Web Servers', parentId },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().data.parentId).toBe(parentId);
  });

  it('renames a folder', async () => {
    const listRes = await app.inject({
      method: 'GET',
      url: `/inventory/${clusterId}/folders`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const folders = listRes.json().data;
    const rootFolder = folders.find((f: { parentId: unknown }) => f.parentId === null);

    const res = await app.inject({
      method: 'PUT',
      url: `/inventory/${clusterId}/folders/${rootFolder.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: 'Production (renamed)' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.name).toBe('Production (renamed)');
  });

  it('upserts a VM placement', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/inventory/${clusterId}/placements/101`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { folderId: null },
    });
    expect(res.statusCode).toBe(200);
    const placement = res.json().data;
    expect(placement.vmid).toBe(101);
    expect(placement.folderId).toBeNull();
  });

  it('moves VM to a folder', async () => {
    const listRes = await app.inject({
      method: 'GET',
      url: `/inventory/${clusterId}/folders`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const folderId: string = listRes.json().data[0].id;

    const res = await app.inject({
      method: 'PUT',
      url: `/inventory/${clusterId}/placements/101`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { folderId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.folderId).toBe(folderId);
  });

  it('lists placements', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/inventory/${clusterId}/placements`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.length).toBeGreaterThanOrEqual(1);
  });

  it('deletes a folder', async () => {
    // Create a folder then delete it
    const createRes = await app.inject({
      method: 'POST',
      url: `/inventory/${clusterId}/folders`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: 'ToDelete' },
    });
    const folderId: string = createRes.json().data.id;

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/inventory/${clusterId}/folders/${folderId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(delRes.statusCode).toBe(204);
  });

  it('rejects unauthenticated requests', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/inventory/${clusterId}/folders`,
    });
    expect(res.statusCode).toBe(401);
  });
});
