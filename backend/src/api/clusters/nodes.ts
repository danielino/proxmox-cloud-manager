import type { FastifyInstance } from 'fastify';
import { authenticate, requirePermission } from '../../core/auth/rbac.js';
import { clusterManager } from '../../core/proxmox/cluster-manager.js';
import { enqueue } from '../../core/proxmox/rate-limiter.js';

interface PveNode {
  node: string;
  status: string;
  cpu?: number;
  maxcpu?: number;
  mem?: number;
  maxmem?: number;
  disk?: number;
  maxdisk?: number;
  uptime?: number;
}

interface PveNodeStatus {
  cpu: number;
  cpuinfo: { cpus: number };
  memory: { total: number; used: number };
  rootfs: { total: number; used: number };
  uptime: number;
}

interface PveNodeMetrics {
  data: Array<{ time: number; cpu: number; mem: number }>;
}

export async function nodeRoutes(app: FastifyInstance): Promise<void> {
  // GET /clusters/:clusterId/nodes
  app.get(
    '/:clusterId/nodes',
    { preHandler: [authenticate, requirePermission('nodes:read')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };
      const nodes = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.get<PveNode[]>('/nodes'),
        ),
      );

      let permissionsWarning: string | undefined;

      const shaped = await Promise.all(
        nodes.map(async (n) => {
          // If /nodes returned complete stats, use them directly
          if (n.maxcpu != null && n.maxmem != null) {
            return {
              name: n.node,
              status: n.status,
              cpu: { total: n.maxcpu, usage: n.cpu ?? 0 },
              memory: {
                totalMB: Math.round((n.maxmem ?? 0) / 1024 / 1024),
                usedMB: Math.round((n.mem ?? 0) / 1024 / 1024),
              },
              storage: {
                totalGB: Math.round((n.maxdisk ?? 0) / 1024 / 1024 / 1024),
                usedGB: Math.round((n.disk ?? 0) / 1024 / 1024 / 1024),
              },
              uptime: n.uptime ?? 0,
            };
          }

          if (n.status !== 'online') {
            return {
              name: n.node,
              status: n.status,
              cpu: { total: 0, usage: 0 },
              memory: { totalMB: 0, usedMB: 0 },
              storage: { totalGB: 0, usedGB: 0 },
              uptime: 0,
            };
          }

          // Fallback: fetch detailed node status individually
          const rawStatus = await enqueue('reads', () =>
            clusterManager.withFailover(clusterId, (client) =>
              client.get<PveNodeStatus | null>(`/nodes/${n.node}/status`),
            ),
          ).catch(() => null);

          // Proxmox returns { data: null } for permission errors (200 OK)
          if (!rawStatus) {
            permissionsWarning =
              "API token is missing 'Sys.Audit' privilege on /nodes. " +
              'Grant it in Proxmox: Datacenter → Permissions → Add → API Token Permission → Path: /nodes, Role: PVEAuditor.';
            return {
              name: n.node,
              status: n.status,
              cpu: { total: 0, usage: 0 },
              memory: { totalMB: 0, usedMB: 0 },
              storage: { totalGB: 0, usedGB: 0 },
              uptime: 0,
            };
          }

          return {
            name: n.node,
            status: n.status,
            cpu: { total: rawStatus.cpuinfo.cpus, usage: rawStatus.cpu ?? 0 },
            memory: {
              totalMB: Math.round(rawStatus.memory.total / 1024 / 1024),
              usedMB: Math.round(rawStatus.memory.used / 1024 / 1024),
            },
            storage: {
              totalGB: Math.round(rawStatus.rootfs.total / 1024 / 1024 / 1024),
              usedGB: Math.round(rawStatus.rootfs.used / 1024 / 1024 / 1024),
            },
            uptime: rawStatus.uptime ?? 0,
          };
        }),
      );

      return reply.send({ data: shaped, ...(permissionsWarning && { warning: permissionsWarning }) });
    },
  );

  // GET /clusters/:clusterId/nodes/:nodeName/metrics
  app.get(
    '/:clusterId/nodes/:nodeName/metrics',
    { preHandler: [authenticate, requirePermission('nodes:read')] },
    async (request, reply) => {
      const { clusterId, nodeName } = request.params as { clusterId: string; nodeName: string };
      const { timeframe = '1h' } = request.query as { timeframe?: string };

      const TIMEFRAME_MAP: Record<string, { timeframe: string; cf: string }> = {
        '1h': { timeframe: 'hour', cf: 'AVERAGE' },
        '6h': { timeframe: 'hour', cf: 'AVERAGE' },
        '24h': { timeframe: 'day', cf: 'AVERAGE' },
        '7d': { timeframe: 'week', cf: 'AVERAGE' },
      };

      const tfParams = TIMEFRAME_MAP[timeframe] ?? TIMEFRAME_MAP['1h'];

      const metrics = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.get<PveNodeMetrics>(`/nodes/${nodeName}/rrddata`, tfParams),
        ),
      );

      const timestamps = metrics.data.map((d) => d.time * 1000);
      const cpuValues = metrics.data.map((d) => d.cpu ?? 0);
      const memValues = metrics.data.map((d) => d.mem ?? 0);

      return reply.send({
        data: {
          nodeName,
          timeframe,
          resolution: timestamps.length > 1 ? timestamps[1] - timestamps[0] : 0,
          series: {
            cpu: { timestamps, values: cpuValues },
            memory: { timestamps, values: memValues },
          },
        },
      });
    },
  );
}
