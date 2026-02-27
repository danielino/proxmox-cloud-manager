import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, requirePermission } from '../../core/auth/rbac.js';
import {
  registerCluster,
  getCluster,
  getClusters,
  removeCluster,
} from '../../core/proxmox/cluster-service.js';
import { logAction } from '../../core/audit/audit-service.js';

const createClusterSchema = z.object({
  name: z.string().min(1).max(64),
  endpoints: z.array(z.object({ host: z.string().min(1), port: z.number().int().min(1).max(65535) })).min(1),
  apiTokenId: z.string().min(1),
  apiTokenSecret: z.string().min(1),
  tlsVerify: z.boolean().default(false),
});

export async function clusterRoutes(app: FastifyInstance): Promise<void> {
  // GET /clusters
  app.get('/', { preHandler: [authenticate] }, async (request, reply) => {
    const clusters = await getClusters(request.user.sub, request.user.role);
    return reply.send({ data: clusters });
  });

  // POST /clusters
  app.post(
    '/',
    { preHandler: [authenticate, requirePermission('clusters:write')] },
    async (request, reply) => {
      const body = createClusterSchema.parse(request.body);
      const cluster = await registerCluster(body, request.user.sub);
      await logAction({
        userId: request.user.sub,
        username: request.user.username,
        action: 'cluster.create',
        resourceType: 'cluster',
        resourceId: cluster.id,
        resourceName: cluster.name,
        ipAddress: request.ip,
      });
      return reply.status(201).send({ data: cluster });
    },
  );

  // GET /clusters/:clusterId
  app.get(
    '/:clusterId',
    { preHandler: [authenticate, requirePermission('clusters:read')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };
      const cluster = await getCluster(clusterId);
      return reply.send({ data: cluster });
    },
  );

  // DELETE /clusters/:clusterId
  app.delete(
    '/:clusterId',
    { preHandler: [authenticate, requirePermission('clusters:delete')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };
      const cluster = await getCluster(clusterId);
      await removeCluster(clusterId);
      await logAction({
        userId: request.user.sub,
        username: request.user.username,
        action: 'cluster.delete',
        resourceType: 'cluster',
        resourceId: clusterId,
        resourceName: cluster.name,
        ipAddress: request.ip,
      });
      return reply.status(204).send();
    },
  );
}
