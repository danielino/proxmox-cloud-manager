import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { initPool, closePool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { authRoutes } from '../../src/api/auth/routes.js';
import { nodeRoutes } from '../../src/api/clusters/nodes.js';
import { resourceRoutes } from '../../src/api/clusters/resources.js';
import { createUser } from '../../src/core/auth/user-service.js';
import { clusterManager } from '../../src/core/proxmox/cluster-manager.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/cloud_manager_test';

const MOCK_NODES = [
  { node: 'pve01', status: 'online', cpu: 0.12, maxcpu: 16, mem: 4294967296, maxmem: 17179869184, disk: 0, maxdisk: 107374182400, uptime: 86400 },
];

const MOCK_RESOURCES = [
  { id: 'qemu/100', vmid: 100, type: 'qemu', name: 'web-server', node: 'pve01', status: 'running', cpu: 0.05, maxcpu: 2, mem: 1073741824, maxmem: 2147483648, uptime: 3600 },
  { id: 'lxc/101', vmid: 101, type: 'lxc', name: 'db-container', node: 'pve01', status: 'stopped', cpu: 0, maxcpu: 1, mem: 0, maxmem: 536870912, uptime: 0 },
];

vi.mock('../../src/core/proxmox/cluster-manager.js', () => ({
  clusterManager: {
    withFailover: vi.fn(),
    has: vi.fn().mockReturnValue(true),
  },
}));

describe('resource API routes', () => {
  let app: FastifyInstance;
  let token: string;
  const clusterId = '00000000-0000-0000-0000-000000000001';

  beforeAll(async () => {
    process.env.JWT_SECRET = 'integration-test-secret-32chars!!';
    process.env.JWT_EXPIRES_IN = '1h';

    initPool(TEST_DB_URL);
    await runMigrations(initPool(TEST_DB_URL));

    await createUser({ username: 'resource-admin', email: 'radmin@example.com', password: 'Pass123!', role: 'admin' }).catch(() => {});

    app = Fastify();
    app.register(authRoutes, { prefix: '/auth' });
    app.register(nodeRoutes, { prefix: '/clusters' });
    app.register(resourceRoutes, { prefix: '/clusters' });
    await app.ready();

    const loginRes = await app.inject({
      method: 'POST', url: '/auth/login',
      payload: { username: 'resource-admin', password: 'Pass123!' },
    });
    token = loginRes.json().data.token;
  });

  afterAll(async () => {
    await app.close();
    await closePool();
  });

  it('GET /clusters/:id/nodes returns node list', async () => {
    vi.mocked(clusterManager.withFailover).mockResolvedValueOnce(MOCK_NODES);

    const res = await app.inject({
      method: 'GET', url: `/clusters/${clusterId}/nodes`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(Array.isArray(data)).toBe(true);
    expect(data[0].name).toBe('pve01');
    expect(data[0].cpu.total).toBe(16);
  });

  it('GET /clusters/:id/resources returns VM list', async () => {
    vi.mocked(clusterManager.withFailover).mockResolvedValueOnce(MOCK_RESOURCES);

    const res = await app.inject({
      method: 'GET', url: `/clusters/${clusterId}/resources`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data).toHaveLength(2);
    expect(data[0].type).toBe('vm');
    expect(data[1].type).toBe('container');
  });

  it('POST /clusters/:id/vms/:vmid/action returns task for start', async () => {
    vi.mocked(clusterManager.withFailover)
      .mockResolvedValueOnce(MOCK_RESOURCES)  // resources lookup
      .mockResolvedValueOnce('UPID:pve01:000123:ABC:qmstart:100:root@pam:'); // action

    const res = await app.inject({
      method: 'POST', url: `/clusters/${clusterId}/vms/101/action`,
      headers: { authorization: `Bearer ${token}` },
      payload: { action: 'start' },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json().data.taskId).toBeDefined();
    expect(res.json().data.status).toBe('running');
  });

  it('GET /clusters/:id/templates returns templates only', async () => {
    const mixedResources = [
      { id: 'qemu/100', vmid: 100, type: 'qemu', name: 'debian-tpl', node: 'pve01', status: 'stopped', cpu: 0, maxcpu: 2, mem: 0, maxmem: 2147483648, uptime: 0, template: 1 },
      { id: 'qemu/101', vmid: 101, type: 'qemu', name: 'web-server', node: 'pve01', status: 'running', cpu: 0.05, maxcpu: 2, mem: 1073741824, maxmem: 2147483648, uptime: 3600, template: 0 },
      { id: 'lxc/102', vmid: 102, type: 'lxc', name: 'container', node: 'pve01', status: 'running', cpu: 0, maxcpu: 1, mem: 0, maxmem: 536870912, uptime: 0, template: 1 },
    ];
    vi.mocked(clusterManager.withFailover).mockResolvedValueOnce(mixedResources);

    const res = await app.inject({
      method: 'GET', url: `/clusters/${clusterId}/templates`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    // Only qemu templates, not lxc and not non-template VMs
    expect(data).toHaveLength(1);
    expect(data[0].vmid).toBe(100);
    expect(data[0].name).toBe('debian-tpl');
    expect(data[0].node).toBe('pve01');
  });

  it('POST /clusters/:id/nodes/:node/qemu/:vmid/clone clones a template', async () => {
    const upid = 'UPID:pve01:000789:GHI:qmclone:100:root@pam:';
    vi.mocked(clusterManager.withFailover).mockResolvedValueOnce(upid);

    const res = await app.inject({
      method: 'POST', url: `/clusters/${clusterId}/nodes/pve01/qemu/100/clone`,
      headers: { authorization: `Bearer ${token}` },
      payload: { newid: 200, name: 'my-clone', full: true, storage: 'local-lvm' },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json().data.upid).toBe(upid);
    expect(res.json().data.vmid).toBe(200);
  });

  it('POST clone rejects invalid new VM name', async () => {
    const res = await app.inject({
      method: 'POST', url: `/clusters/${clusterId}/nodes/pve01/qemu/100/clone`,
      headers: { authorization: `Bearer ${token}` },
      payload: { newid: 201, name: '1bad-name', full: true, storage: 'local-lvm' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('GET /clusters/:id/nextid returns next available VM ID', async () => {
    vi.mocked(clusterManager.withFailover).mockResolvedValueOnce(200);

    const res = await app.inject({
      method: 'GET', url: `/clusters/${clusterId}/nextid`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.vmid).toBe(200);
  });

  it('POST /clusters/:id/nodes/:node/vms creates VM and returns upid + vmid', async () => {
    const upid = 'UPID:pve01:000456:DEF:qmcreate:300:root@pam:';
    vi.mocked(clusterManager.withFailover).mockResolvedValueOnce(upid);

    const res = await app.inject({
      method: 'POST', url: `/clusters/${clusterId}/nodes/pve01/vms`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        vmid: 300,
        name: 'test-vm',
        memory: 512,
        cores: 2,
        sockets: 1,
        ostype: 'l26',
        storage: 'local-lvm',
        diskSizeGB: 20,
        diskBus: 'scsi',
        net0Bridge: 'vmbr0',
        netModel: 'virtio',
        start: false,
      },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json().data.upid).toBe(upid);
    expect(res.json().data.vmid).toBe(300);
  });

  it('POST /clusters/:id/nodes/:node/vms rejects invalid VM name', async () => {
    const res = await app.inject({
      method: 'POST', url: `/clusters/${clusterId}/nodes/pve01/vms`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        vmid: 301,
        name: '123-invalid-start',
        memory: 512,
        cores: 1,
        sockets: 1,
        ostype: 'l26',
        storage: 'local-lvm',
        diskSizeGB: 10,
        diskBus: 'scsi',
        net0Bridge: 'vmbr0',
        netModel: 'virtio',
        start: false,
      },
    });
    expect(res.statusCode).toBe(400);
  });
});
