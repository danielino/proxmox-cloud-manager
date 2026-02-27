import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, requirePermission } from '../../core/auth/rbac.js';
import {
  listFolders,
  createFolder,
  updateFolder,
  deleteFolder,
  listPlacements,
  upsertPlacement,
} from '../../db/queries/inventory.js';

// ─── Schemas ──────────────────────────────────────────────────────────────────

const createFolderSchema = z.object({
  name: z.string().min(1).max(64),
  parentId: z.string().uuid().nullable().optional(),
});

const updateFolderSchema = z.object({
  name: z.string().min(1).max(64).optional(),
  parentId: z.string().uuid().nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

const movePlacementSchema = z.object({
  folderId: z.string().uuid().nullable(),
});

// ─── Routes ───────────────────────────────────────────────────────────────────

export async function inventoryRoutes(app: FastifyInstance): Promise<void> {
  // GET /:clusterId/folders
  app.get(
    '/:clusterId/folders',
    { preHandler: [authenticate, requirePermission('clusters:read')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };
      const folders = await listFolders(clusterId);
      return reply.send({ data: folders });
    },
  );

  // POST /:clusterId/folders
  app.post(
    '/:clusterId/folders',
    { preHandler: [authenticate, requirePermission('clusters:write')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };
      const body = createFolderSchema.parse(request.body);
      const folder = await createFolder(clusterId, body.parentId ?? null, body.name);
      return reply.status(201).send({ data: folder });
    },
  );

  // PUT /:clusterId/folders/:folderId
  app.put(
    '/:clusterId/folders/:folderId',
    { preHandler: [authenticate, requirePermission('clusters:write')] },
    async (request, reply) => {
      const { folderId } = request.params as { clusterId: string; folderId: string };
      const body = updateFolderSchema.parse(request.body);
      const folder = await updateFolder(folderId, body);
      return reply.send({ data: folder });
    },
  );

  // DELETE /:clusterId/folders/:folderId
  app.delete(
    '/:clusterId/folders/:folderId',
    { preHandler: [authenticate, requirePermission('clusters:write')] },
    async (request, reply) => {
      const { folderId } = request.params as { clusterId: string; folderId: string };
      await deleteFolder(folderId);
      return reply.status(204).send();
    },
  );

  // GET /:clusterId/placements
  app.get(
    '/:clusterId/placements',
    { preHandler: [authenticate, requirePermission('clusters:read')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };
      const placements = await listPlacements(clusterId);
      return reply.send({ data: placements });
    },
  );

  // PUT /:clusterId/placements/:vmid
  app.put(
    '/:clusterId/placements/:vmid',
    { preHandler: [authenticate, requirePermission('clusters:write')] },
    async (request, reply) => {
      const { clusterId, vmid } = request.params as { clusterId: string; vmid: string };
      const body = movePlacementSchema.parse(request.body);
      const placement = await upsertPlacement(clusterId, parseInt(vmid, 10), body.folderId);
      return reply.send({ data: placement });
    },
  );
}
