import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, requirePermission } from '../../core/auth/rbac.js';
import { paasOrchestrator } from '../../core/paas/orchestrator.js';
import { pluginRegistry } from '../../core/paas/plugin-registry.js';
import {
  listServices,
  getService,
} from '../../db/queries/services.js';
import { ConflictError, NotFoundError } from '../../core/errors.js';

// ─── Request schemas ───────────────────────────────────────────────────────────

const createServiceSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z][a-z0-9-]*$/, 'Name must start with a letter and contain only lowercase letters, digits, and hyphens'),
  pluginType: z.string().min(1),
  config: z.record(z.unknown()).default({}),
  nodeName: z.string().min(1),
  resources: z.object({
    cpu: z.number().int().min(1),
    memoryMB: z.number().int().min(64),
    storageMB: z.number().int().min(256),
  }),
});

const scaleSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('vertical'),
    resources: z.object({
      cpu: z.number().int().min(1),
      memoryMB: z.number().int().min(64),
      storageMB: z.number().int().min(256),
    }),
  }),
  z.object({
    type: z.literal('horizontal'),
    replicas: z.number().int().min(1).max(10),
  }),
]);

const actionSchema = z.object({
  action: z.enum(['start', 'stop', 'destroy']),
});

const listQuerySchema = z.object({
  state: z.string().optional(),
  pluginType: z.string().optional(),
});

// ─── Routes ───────────────────────────────────────────────────────────────────

export async function serviceRoutes(app: FastifyInstance): Promise<void> {
  // GET /:clusterId/services
  app.get(
    '/:clusterId/services',
    { preHandler: [authenticate, requirePermission('services:read')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };
      const query = listQuerySchema.parse(request.query);

      const services = await listServices(clusterId, {
        state: query.state as Parameters<typeof listServices>[1] extends { state?: infer S } ? S : never,
        pluginType: query.pluginType,
      });

      return reply.send({ data: services });
    },
  );

  // POST /:clusterId/services
  app.post(
    '/:clusterId/services',
    { preHandler: [authenticate, requirePermission('services:write')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };
      const body = createServiceSchema.parse(request.body);

      // Check for name conflict
      const { getServiceByName } = await import('../../db/queries/services.js');
      const existing = await getServiceByName(clusterId, body.name);
      if (existing) {
        throw new ConflictError(`Service '${body.name}' already exists in this cluster`);
      }

      // Validate plugin config
      pluginRegistry.validateConfig(body.pluginType, body.config);

      const { serviceId, operationId } = await paasOrchestrator.provision({
        clusterId,
        name: body.name,
        pluginType: body.pluginType,
        config: body.config,
        targetNode: body.nodeName,
        resources: body.resources,
        requestUserId: request.user.sub,
        requestUsername: request.user.username,
        requestIp: request.ip,
      });

      return reply.status(202).send({
        data: {
          serviceId,
          operationId,
          message: 'Service provisioning started',
        },
      });
    },
  );

  // GET /:clusterId/services/:serviceId
  app.get(
    '/:clusterId/services/:serviceId',
    { preHandler: [authenticate, requirePermission('services:read')] },
    async (request, reply) => {
      const { clusterId, serviceId } = request.params as {
        clusterId: string;
        serviceId: string;
      };

      const service = await getService(serviceId);

      // Verify the service belongs to the requested cluster
      if (service.clusterId !== clusterId) {
        throw new NotFoundError('Service', serviceId);
      }

      return reply.send({ data: service });
    },
  );

  // POST /:clusterId/services/:serviceId/scale
  app.post(
    '/:clusterId/services/:serviceId/scale',
    { preHandler: [authenticate, requirePermission('services:scale')] },
    async (request, reply) => {
      const { clusterId, serviceId } = request.params as {
        clusterId: string;
        serviceId: string;
      };

      const body = scaleSchema.parse(request.body);

      // Verify service belongs to cluster
      const service = await getService(serviceId);
      if (service.clusterId !== clusterId) {
        throw new NotFoundError('Service', serviceId);
      }

      let result: { operationId: string };

      if (body.type === 'vertical') {
        result = await paasOrchestrator.scaleVertical(serviceId, body.resources, {
          requestUserId: request.user.sub,
          requestUsername: request.user.username,
          requestIp: request.ip,
        });
      } else {
        result = await paasOrchestrator.scaleHorizontal(serviceId, body.replicas, {
          requestUserId: request.user.sub,
          requestUsername: request.user.username,
          requestIp: request.ip,
        });
      }

      return reply.status(202).send({
        data: {
          operationId: result.operationId,
          message: `Service ${body.type} scaling started`,
        },
      });
    },
  );

  // POST /:clusterId/services/:serviceId/action
  app.post(
    '/:clusterId/services/:serviceId/action',
    { preHandler: [authenticate, requirePermission('services:write')] },
    async (request, reply) => {
      const { clusterId, serviceId } = request.params as {
        clusterId: string;
        serviceId: string;
      };

      const body = actionSchema.parse(request.body);

      // Verify service belongs to cluster
      const service = await getService(serviceId);
      if (service.clusterId !== clusterId) {
        throw new NotFoundError('Service', serviceId);
      }

      switch (body.action) {
        case 'start':
          await paasOrchestrator.start(serviceId);
          return reply.send({ data: { message: 'Service started' } });

        case 'stop':
          await paasOrchestrator.stop(serviceId);
          return reply.send({ data: { message: 'Service stopped' } });

        case 'destroy': {
          const result = await paasOrchestrator.destroy(serviceId, {
            requestUserId: request.user.sub,
            requestUsername: request.user.username,
            requestIp: request.ip,
          });
          return reply.status(202).send({
            data: {
              operationId: result.operationId,
              message: 'Service destruction started',
            },
          });
        }
      }
    },
  );

  // POST /:clusterId/services/:serviceId/backup — stub
  app.post(
    '/:clusterId/services/:serviceId/backup',
    { preHandler: [authenticate, requirePermission('services:write')] },
    async (_request, reply) => {
      return reply.status(501).send({
        error: { code: 'NOT_IMPLEMENTED', message: 'Backup functionality is not yet implemented' },
      });
    },
  );

  // POST /:clusterId/services/:serviceId/restore — stub
  app.post(
    '/:clusterId/services/:serviceId/restore',
    { preHandler: [authenticate, requirePermission('services:write')] },
    async (_request, reply) => {
      return reply.status(501).send({
        error: { code: 'NOT_IMPLEMENTED', message: 'Restore functionality is not yet implemented' },
      });
    },
  );
}
