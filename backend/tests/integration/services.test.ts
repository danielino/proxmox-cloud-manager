import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { initPool, closePool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { serviceRoutes } from '../../src/api/services/routes.js';
import { catalogRoutes } from '../../src/api/services/catalog.js';
import { authRoutes } from '../../src/api/auth/routes.js';
import { clusterRoutes } from '../../src/api/clusters/routes.js';
import { createUser } from '../../src/core/auth/user-service.js';
import { pluginRegistry } from '../../src/core/paas/plugin-registry.js';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres:postgres@localhost:5432/cloud_manager_test';

// ─── Mocks ───────────────────────────────────────────────────────────────────

vi.mock('../../src/core/proxmox/client.js', () => ({
  ProxmoxClient: vi.fn().mockImplementation(() => ({
    get: vi.fn().mockResolvedValue({ version: '8.2.4', release: '4', repoid: 'abc' }),
    post: vi.fn().mockResolvedValue('UPID:node:00000000:00000000:00000000:testjob::root@pam:'),
    delete: vi.fn().mockResolvedValue('UPID:node:00000000:00000000:00000000:testjob::root@pam:'),
  })),
}));

vi.mock('../../src/core/proxmox/cluster-manager.js', () => ({
  clusterManager: {
    register: vi.fn(),
    remove: vi.fn(),
    has: vi.fn().mockReturnValue(true),
    withFailover: vi.fn(),
    getClient: vi.fn().mockReturnValue({
      get: vi.fn().mockResolvedValue({ version: '8.2.4' }),
      post: vi.fn().mockResolvedValue('UPID:node:00000000:00000000:00000000:testjob::root@pam:'),
      delete: vi.fn().mockResolvedValue('UPID:node:00000000:00000000:00000000:testjob::root@pam:'),
    }),
  },
}));

vi.mock('../../src/core/proxmox/task-poller.js', () => ({
  waitForTask: vi.fn().mockResolvedValue({
    upid: 'UPID:node:test',
    exitstatus: 'OK',
    log: [],
  }),
}));

// Mock the orchestrator's provision to bypass real Proxmox calls
vi.mock('../../src/core/paas/orchestrator.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/core/paas/orchestrator.js')>();

  return {
    ...original,
    paasOrchestrator: {
      provision: vi.fn().mockImplementation(async (params: {
        clusterId: string;
        name: string;
        pluginType: string;
        config: Record<string, unknown>;
        targetNode: string;
        resources: { cpu: number; memoryMB: number; storageMB: number };
        requestUserId: string;
        requestUsername: string;
        requestIp?: string;
      }) => {
        // Directly create the service in DB without async provisioning
        const { createService, updateServiceState } = await import('../../src/db/queries/services.js');
        const { createOperation, completeOperation } = await import('../../src/db/queries/operations.js');
        const { randomUUID } = await import('node:crypto');

        const manifest = pluginRegistry.getManifest(params.pluginType);
        const service = await createService({
          name: params.name,
          clusterId: params.clusterId,
          pluginType: params.pluginType,
          pluginVersion: manifest.version,
          nodeName: params.targetNode,
          resources: params.resources,
          config: params.config,
        });

        const operationId = randomUUID();
        await createOperation({ id: operationId, serviceId: service.id, operationType: 'provision' });
        await updateServiceState(service.id, 'running', {
          endpoint: `${params.targetNode}:5432`,
          proxmoxVmid: 100,
          operationId: null,
        });
        await completeOperation(operationId);

        return { serviceId: service.id, operationId };
      }),
      destroy: vi.fn().mockImplementation(async (serviceId: string) => {
        const { updateServiceState } = await import('../../src/db/queries/services.js');
        const { createOperation, completeOperation } = await import('../../src/db/queries/operations.js');
        const { randomUUID } = await import('node:crypto');

        const operationId = randomUUID();
        await createOperation({ id: operationId, serviceId, operationType: 'destroy' });
        await updateServiceState(serviceId, 'destroyed', {
          operationId: null,
          destroyedAt: new Date(),
        });
        await completeOperation(operationId);

        return { operationId };
      }),
      start: vi.fn(),
      stop: vi.fn(),
      scaleVertical: vi.fn().mockResolvedValue({ operationId: 'test-op-id' }),
      scaleHorizontal: vi.fn().mockResolvedValue({ operationId: 'test-op-id' }),
    },
    buildProxmoxContext: original.buildProxmoxContext,
  };
});

// ─── Test setup ───────────────────────────────────────────────────────────────

describe('services API routes', () => {
  let app: FastifyInstance;
  let adminToken: string;
  let clusterId: string;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'integration-test-secret-32chars!!';
    process.env.JWT_EXPIRES_IN = '1h';

    const pool = initPool(TEST_DB_URL);
    await runMigrations(pool);

    // Load plugins for catalog tests
    const pluginsDir = new URL('../../src/plugins', import.meta.url).pathname;
    await pluginRegistry.loadFromDirectory(pluginsDir, {
      coreVersion: '1.0.0',
      proxmox: {
        getAvailableResources: vi.fn().mockResolvedValue({ cpu: 8, memoryMB: 16384, storageMB: 102400 }),
        createLxc: vi.fn().mockResolvedValue({ vmid: 100 }),
        createVm: vi.fn().mockResolvedValue({ vmid: 101 }),
        destroyVm: vi.fn().mockResolvedValue(undefined),
        startVm: vi.fn().mockResolvedValue(undefined),
        stopVm: vi.fn().mockResolvedValue(undefined),
        execOnVm: vi.fn().mockRejectedValue(new Error('Not implemented')),
        waitForTask: vi.fn().mockResolvedValue({ status: 'stopped', exitstatus: 'OK' }),
      },
      logger: {
        info: () => {},
        warn: () => {},
        error: () => {},
      },
    });

    await createUser({
      username: 'svc-admin',
      email: 'svcadmin@example.com',
      password: 'Pass123!',
      role: 'admin',
    }).catch(() => {});

    app = Fastify({ logger: false });
    app.register(authRoutes, { prefix: '/auth' });
    app.register(clusterRoutes, { prefix: '/clusters' });
    app.register(serviceRoutes, { prefix: '/clusters' });
    app.register(catalogRoutes, { prefix: '' });

    app.setErrorHandler((error, _request, reply) => {
      const paasError = error as { httpStatus?: number; code?: string; message: string; toJSON?: () => unknown };
      if (paasError.httpStatus && paasError.code && paasError.toJSON) {
        reply.status(paasError.httpStatus).send(paasError.toJSON());
        return;
      }
      if (error instanceof Error && error.name === 'ZodError') {
        reply.status(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: error },
        });
        return;
      }
      reply.status(500).send({
        error: { code: 'INTERNAL_ERROR', message: error.message ?? 'An unexpected error occurred' },
      });
    });

    await app.ready();

    // Login
    const loginRes = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username: 'svc-admin', password: 'Pass123!' },
    });
    adminToken = loginRes.json<{ data: { token: string } }>().data.token;

    // Create a cluster to attach services to
    const clusterRes = await app.inject({
      method: 'POST',
      url: '/clusters',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: `svc-test-cluster-${Date.now()}`,
        endpoints: [{ host: '192.168.1.50', port: 8006 }],
        apiTokenId: 'root@pam!token',
        apiTokenSecret: 'secret-uuid',
        tlsVerify: false,
      },
    });
    clusterId = clusterRes.json<{ data: { id: string } }>().data.id;
  });

  afterAll(async () => {
    await app.close();
    await closePool();
  });

  // ─── Catalog ────────────────────────────────────────────────────────────────

  it('GET /catalog returns list of plugins', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/catalog',
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ name: string; category: string }> }>();
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);

    const names = body.data.map((p) => p.name);
    expect(names).toContain('postgresql');
    expect(names).toContain('redis');
    expect(names).toContain('mysql');

    for (const plugin of body.data) {
      expect(plugin.name).toBeDefined();
      expect(plugin.category).toBeDefined();
    }
  });

  // ─── Create service ─────────────────────────────────────────────────────────

  it('POST /clusters/:id/services creates a service in provisioning state', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/clusters/${clusterId}/services`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: `pg-test-${Date.now()}`,
        pluginType: 'postgresql',
        config: { version: '16' },
        nodeName: 'pve-node1',
        resources: { cpu: 2, memoryMB: 1024, storageMB: 4096 },
      },
    });

    expect(res.statusCode).toBe(202);
    const body = res.json<{ data: { serviceId: string; operationId: string } }>();
    expect(body.data.serviceId).toBeDefined();
    expect(body.data.operationId).toBeDefined();
  });

  // ─── List services ──────────────────────────────────────────────────────────

  it('GET /clusters/:id/services lists services for a cluster', async () => {
    // Create a service first
    const createRes = await app.inject({
      method: 'POST',
      url: `/clusters/${clusterId}/services`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: `pg-list-${Date.now()}`,
        pluginType: 'postgresql',
        config: { version: '15' },
        nodeName: 'pve-node1',
        resources: { cpu: 1, memoryMB: 512, storageMB: 2048 },
      },
    });
    expect(createRes.statusCode).toBe(202);

    const res = await app.inject({
      method: 'GET',
      url: `/clusters/${clusterId}/services`,
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: Array<{ id: string; pluginType: string }> }>();
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);
  });

  // ─── Get service detail ─────────────────────────────────────────────────────

  it('GET /clusters/:id/services/:serviceId returns service detail', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: `/clusters/${clusterId}/services`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: `pg-detail-${Date.now()}`,
        pluginType: 'postgresql',
        config: { version: '16' },
        nodeName: 'pve-node1',
        resources: { cpu: 2, memoryMB: 1024, storageMB: 4096 },
      },
    });
    const serviceId = createRes.json<{ data: { serviceId: string } }>().data.serviceId;

    const res = await app.inject({
      method: 'GET',
      url: `/clusters/${clusterId}/services/${serviceId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { id: string; clusterId: string; pluginType: string; replicas: unknown[] } }>();
    expect(body.data.id).toBe(serviceId);
    expect(body.data.clusterId).toBe(clusterId);
    expect(body.data.pluginType).toBe('postgresql');
    expect(Array.isArray(body.data.replicas)).toBe(true);
  });

  // ─── Destroy service ────────────────────────────────────────────────────────

  it('POST /clusters/:id/services/:serviceId/action { action: destroy } destroys a service', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: `/clusters/${clusterId}/services`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: `pg-destroy-${Date.now()}`,
        pluginType: 'postgresql',
        config: { version: '16' },
        nodeName: 'pve-node1',
        resources: { cpu: 2, memoryMB: 1024, storageMB: 4096 },
      },
    });
    const serviceId = createRes.json<{ data: { serviceId: string } }>().data.serviceId;

    const res = await app.inject({
      method: 'POST',
      url: `/clusters/${clusterId}/services/${serviceId}/action`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { action: 'destroy' },
    });

    expect(res.statusCode).toBe(202);
    const body = res.json<{ data: { operationId: string } }>();
    expect(body.data.operationId).toBeDefined();
  });

  // ─── Duplicate name → 409 ───────────────────────────────────────────────────

  it('POST duplicate service name returns 409', async () => {
    const name = `pg-dup-${Date.now()}`;

    const first = await app.inject({
      method: 'POST',
      url: `/clusters/${clusterId}/services`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name,
        pluginType: 'postgresql',
        config: { version: '16' },
        nodeName: 'pve-node1',
        resources: { cpu: 1, memoryMB: 512, storageMB: 2048 },
      },
    });
    expect(first.statusCode).toBe(202);

    const second = await app.inject({
      method: 'POST',
      url: `/clusters/${clusterId}/services`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name,
        pluginType: 'postgresql',
        config: { version: '16' },
        nodeName: 'pve-node1',
        resources: { cpu: 1, memoryMB: 512, storageMB: 2048 },
      },
    });
    expect(second.statusCode).toBe(409);
    const body = second.json<{ error: { code: string } }>();
    expect(body.error.code).toBe('CONFLICT');
  });
});
