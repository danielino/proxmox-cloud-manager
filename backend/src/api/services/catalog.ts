import type { FastifyInstance } from 'fastify';
import type { PluginMetadata } from '@cloud-manager/shared';
import { authenticate, requirePermission } from '../../core/auth/rbac.js';
import { pluginRegistry } from '../../core/paas/plugin-registry.js';

export async function catalogRoutes(app: FastifyInstance): Promise<void> {
  // GET /catalog
  app.get(
    '/catalog',
    { preHandler: [authenticate, requirePermission('catalog:read')] },
    async (_request, reply) => {
      const manifests = pluginRegistry.list();

      const catalog: PluginMetadata[] = manifests.map((manifest) => ({
        name: manifest.name,
        displayName: manifest.displayName,
        version: manifest.version,
        category: manifest.category,
        supportsHorizontalScaling: manifest.supportsHorizontalScaling,
        status: 'ready' as const,
        configSchema: manifest.configSchema,
        minimumResources: manifest.minimumResources,
        engineCompatibility: manifest.engineCompatibility,
      }));

      return reply.send({ data: catalog });
    },
  );
}
