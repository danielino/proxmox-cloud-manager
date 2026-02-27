import { clusterManager } from '../core/proxmox/cluster-manager.js';
import { listClusters } from '../db/queries/clusters.js';
import { topicManager } from './topic-manager.js';

interface ProxmoxResource {
  id: string;
  type: 'vm' | 'lxc' | 'node' | 'storage' | 'pool';
  vmid?: number;
  name?: string;
  node: string;
  status: string;
  cpu?: number;
  mem?: number;
  maxmem?: number;
  uptime?: number;
}

// clusterId → last snapshot
const previousState = new Map<string, Map<string, ProxmoxResource>>();
let pollerInterval: ReturnType<typeof setInterval> | null = null;

export function startResourcePoller(intervalMs = 8_000): void {
  if (pollerInterval) return;

  pollerInterval = setInterval(async () => {
    const clusters = await listClusters().catch(() => []);
    await Promise.allSettled(clusters.map((c) => pollCluster(c.id)));
  }, intervalMs);
}

export function stopResourcePoller(): void {
  if (pollerInterval) {
    clearInterval(pollerInterval);
    pollerInterval = null;
  }
}

async function pollCluster(clusterId: string): Promise<void> {
  if (!clusterManager.has(clusterId)) return;

  try {
    const resources = await clusterManager.withFailover(clusterId, (client) =>
      client.get<ProxmoxResource[]>('/cluster/resources'),
    );

    const current = new Map(resources.map((r) => [r.id, r]));
    const previous = previousState.get(clusterId) ?? new Map<string, ProxmoxResource>();

    for (const [id, resource] of current.entries()) {
      const prev = previous.get(id);
      if (!prev || hasChanged(prev, resource)) {
        topicManager.emit(`clusters.${clusterId}.resources`, {
          topic: `clusters.${clusterId}.resources`,
          event: 'resource.updated',
          payload: {
            type: resource.type === 'lxc' ? 'container' : resource.type as 'vm' | 'node' | 'storage',
            id: resource.vmid ?? id,
            status: resource.status,
            resources: resource.cpu !== undefined
              ? { cpu: resource.cpu, memoryMB: Math.round((resource.mem ?? 0) / 1024 / 1024) }
              : undefined,
          },
          timestamp: Date.now(),
        });
      }
    }

    // Emit deleted resources
    for (const [id] of previous.entries()) {
      if (!current.has(id)) {
        topicManager.emit(`clusters.${clusterId}.resources`, {
          topic: `clusters.${clusterId}.resources`,
          event: 'resource.deleted',
          payload: { id },
          timestamp: Date.now(),
        });
      }
    }

    previousState.set(clusterId, current);
  } catch {
    // Silently skip failed polls — cluster may be temporarily unreachable
  }
}

function hasChanged(prev: ProxmoxResource, curr: ProxmoxResource): boolean {
  return prev.status !== curr.status || prev.cpu !== curr.cpu || prev.mem !== curr.mem;
}
