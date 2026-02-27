import type { FastifyInstance } from 'fastify';
import { authenticate, requirePermission } from '../../core/auth/rbac.js';
import { clusterManager } from '../../core/proxmox/cluster-manager.js';
import { enqueue } from '../../core/proxmox/rate-limiter.js';

interface PveNetworkIface {
  iface: string;
  type: string;
  active?: number;
  autostart?: number;
  address?: string;
  netmask?: string;
  gateway?: string;
  cidr?: string;
  cidr6?: string;
  gateway6?: string;
  bridge_ports?: string;
  bond_slaves?: string;
  comments?: string;
}

export async function pveNetworkRoutes(app: FastifyInstance): Promise<void> {
  // GET /clusters/:clusterId/pve-networks
  app.get(
    '/:clusterId/pve-networks',
    { preHandler: [authenticate, requirePermission('nodes:read')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };

      const nodes = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.get<Array<{ node: string; status: string }>>('/nodes'),
        ),
      );

      const onlineNodes = nodes.filter((n) => n.status === 'online');

      const perNodeNetworks = await Promise.all(
        onlineNodes.map(async (n) => {
          const ifaces = await enqueue('reads', () =>
            clusterManager.withFailover(clusterId, (client) =>
              client.get<PveNetworkIface[]>(`/nodes/${n.node}/network`),
            ),
          ).catch(() => [] as PveNetworkIface[]);

          return {
            node: n.node,
            interfaces: ifaces.map((iface) => ({
              name: iface.iface,
              type: iface.type,
              active: iface.active === 1,
              autostart: iface.autostart === 1,
              address: iface.cidr ?? iface.address ?? null,
              gateway: iface.gateway ?? null,
              address6: iface.cidr6 ?? null,
              bridgePorts: iface.bridge_ports ?? null,
              bondSlaves: iface.bond_slaves ?? null,
              comments: iface.comments ?? null,
            })),
          };
        }),
      );

      return reply.send({ data: perNodeNetworks });
    },
  );
}
