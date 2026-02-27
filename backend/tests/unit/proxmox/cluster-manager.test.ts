import { describe, it, expect, vi } from 'vitest';
import { ClusterManager } from '../../../src/core/proxmox/cluster-manager.js';
import { NotFoundError } from '../../../src/core/errors.js';

const mockRegistration = {
  id: 'cluster-1',
  name: 'Test Cluster',
  endpoints: [{ host: 'pve01.example.com', port: 8006 }],
  apiTokenId: 'root@pam!token',
  apiTokenSecret: 'secret',
  tlsVerify: false,
};

describe('ClusterManager', () => {
  it('register and getClient returns a client', () => {
    const mgr = new ClusterManager();
    mgr.register(mockRegistration);
    const client = mgr.getClient('cluster-1');
    expect(client).toBeDefined();
  });

  it('getClient throws NotFoundError for unknown cluster', () => {
    const mgr = new ClusterManager();
    expect(() => mgr.getClient('unknown')).toThrow(NotFoundError);
  });

  it('remove deletes cluster', () => {
    const mgr = new ClusterManager();
    mgr.register(mockRegistration);
    mgr.remove('cluster-1');
    expect(mgr.has('cluster-1')).toBe(false);
  });

  it('listClusters returns registered clusters', () => {
    const mgr = new ClusterManager();
    mgr.register(mockRegistration);
    mgr.register({ ...mockRegistration, id: 'cluster-2', name: 'Cluster 2' });
    expect(mgr.listClusters()).toHaveLength(2);
  });

  it('withFailover succeeds on first endpoint', async () => {
    const mgr = new ClusterManager();
    mgr.register(mockRegistration);
    const result = await mgr.withFailover('cluster-1', async () => 'success');
    expect(result).toBe('success');
  });

  it('withFailover fails over to next endpoint on retryable error', async () => {
    const mgr = new ClusterManager();
    mgr.register({
      ...mockRegistration,
      endpoints: [
        { host: 'pve01.example.com', port: 8006 },
        { host: 'pve02.example.com', port: 8006 },
      ],
    });

    let callCount = 0;
    const result = await mgr.withFailover('cluster-1', async () => {
      callCount++;
      if (callCount === 1) {
        const err = new Error('Connection refused') as Error & { retryable: boolean };
        err.retryable = true;
        throw err;
      }
      return 'success from failover';
    });

    expect(result).toBe('success from failover');
    expect(callCount).toBe(2);
  });
});
