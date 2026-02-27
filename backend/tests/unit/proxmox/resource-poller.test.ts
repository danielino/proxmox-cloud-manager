import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startResourcePoller, stopResourcePoller } from '../../../src/ws/resource-poller.js';
import { topicManager } from '../../../src/ws/topic-manager.js';

vi.mock('../../../src/db/queries/clusters.js', () => ({
  listClusters: vi.fn().mockResolvedValue([{ id: 'cluster-1', status: 'connected' }]),
}));

vi.mock('../../../src/core/proxmox/cluster-manager.js', () => ({
  clusterManager: {
    has: vi.fn().mockReturnValue(true),
    withFailover: vi.fn(),
  },
}));

import { clusterManager } from '../../../src/core/proxmox/cluster-manager.js';

describe('resource poller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(topicManager, 'emit');
  });

  afterEach(() => {
    stopResourcePoller();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('emits resource.updated events when state changes', async () => {
    vi.mocked(clusterManager.withFailover)
      .mockResolvedValueOnce([
        { id: 'qemu/100', type: 'qemu', vmid: 100, node: 'pve01', status: 'running', cpu: 0.1, mem: 1073741824 },
      ])
      .mockResolvedValueOnce([
        { id: 'qemu/100', type: 'qemu', vmid: 100, node: 'pve01', status: 'stopped', cpu: 0, mem: 0 },
      ]);

    startResourcePoller(100);

    // First poll
    await vi.advanceTimersByTimeAsync(100);
    await Promise.resolve();

    // Second poll — status changed
    await vi.advanceTimersByTimeAsync(100);
    await Promise.resolve();

    expect(topicManager.emit).toHaveBeenCalledWith(
      'clusters.cluster-1.resources',
      expect.objectContaining({ event: 'resource.updated' }),
    );
  });

  it('does not emit when nothing changed', async () => {
    const resources = [
      { id: 'qemu/100', type: 'qemu', vmid: 100, node: 'pve01', status: 'running', cpu: 0.1, mem: 1073741824 },
    ];
    vi.mocked(clusterManager.withFailover)
      .mockResolvedValue(resources);

    startResourcePoller(100);

    await vi.advanceTimersByTimeAsync(100);
    await Promise.resolve();
    const firstCallCount = vi.mocked(topicManager.emit).mock.calls.length;

    await vi.advanceTimersByTimeAsync(100);
    await Promise.resolve();

    // No new events — same state
    expect(vi.mocked(topicManager.emit).mock.calls.length).toBe(firstCallCount);
  });

  it('stopResourcePoller prevents further polling', async () => {
    vi.mocked(clusterManager.withFailover).mockResolvedValue([]);
    startResourcePoller(100);
    stopResourcePoller();

    await vi.advanceTimersByTimeAsync(500);
    expect(vi.mocked(topicManager.emit)).not.toHaveBeenCalled();
  });
});
