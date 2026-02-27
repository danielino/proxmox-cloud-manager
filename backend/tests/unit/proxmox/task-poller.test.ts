import { describe, it, expect, vi, beforeEach } from 'vitest';
import { waitForTask } from '../../../src/core/proxmox/task-poller.js';
import { ProxmoxClient } from '../../../src/core/proxmox/client.js';

describe('task poller', () => {
  let client: ProxmoxClient;
  let getMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    getMock = vi.fn();
    client = { get: getMock } as unknown as ProxmoxClient;
  });

  it('resolves when task stops with OK', async () => {
    getMock
      .mockResolvedValueOnce({ status: 'running' })
      .mockResolvedValueOnce({ status: 'stopped', exitstatus: 'OK' })
      .mockResolvedValueOnce([{ n: 1, t: 'Creating VM' }, { n: 2, t: 'Done' }]);

    const result = await waitForTask(client, 'pve01', 'UPID:test', { pollIntervalMs: 1 });
    expect(result.exitstatus).toBe('OK');
    expect(result.log).toEqual(['Creating VM', 'Done']);
  });

  it('resolves immediately if already stopped', async () => {
    getMock
      .mockResolvedValueOnce({ status: 'stopped', exitstatus: 'OK' })
      .mockResolvedValueOnce([]);

    const result = await waitForTask(client, 'pve01', 'UPID:test', { pollIntervalMs: 1 });
    expect(result.exitstatus).toBe('OK');
  });

  it('times out if task never completes', async () => {
    getMock.mockResolvedValue({ status: 'running' });

    await expect(
      waitForTask(client, 'pve01', 'UPID:test', { pollIntervalMs: 1, timeoutMs: 10 }),
    ).rejects.toThrow(/timed out/);
  });
});
