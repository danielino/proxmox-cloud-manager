import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, requirePermission } from '../../core/auth/rbac.js';
import { clusterManager } from '../../core/proxmox/cluster-manager.js';
import { enqueue } from '../../core/proxmox/rate-limiter.js';
import { Readable } from 'node:stream';

interface PveStorageStatus {
  storage: string;
  type: string;
  content: string;
  used?: number;
  avail?: number;
  total?: number;
  active?: number;
  enabled?: number;
  shared?: number;
  path?: string;
  nodes?: string;
}

interface PveStorageContent {
  volid: string;
  content: string;
  format: string;
  size?: number;
  ctime?: number;
  vmid?: number;
  notes?: string;
}

const createStorageSchema = z.object({
  storage: z.string().min(1).max(64),
  type: z.enum(['dir', 'lvm', 'lvmthin', 'nfs', 'cifs', 'zfspool', 'rbd', 'cephfs', 'btrfs']),
  content: z.string().min(1),
  path: z.string().optional(),
  server: z.string().optional(),
  export: z.string().optional(),
  pool: z.string().optional(),
  nodes: z.string().optional(),
  shared: z.boolean().optional(),
  disable: z.boolean().optional(),
});

const updateStorageSchema = z.object({
  content: z.string().optional(),
  nodes: z.string().optional(),
  shared: z.boolean().optional(),
  disable: z.boolean().optional(),
});

export async function storageRoutes(app: FastifyInstance): Promise<void> {
  // GET /clusters/:clusterId/storage
  app.get(
    '/:clusterId/storage',
    { preHandler: [authenticate, requirePermission('nodes:read')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };

      const nodes = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.get<Array<{ node: string; status: string }>>('/nodes'),
        ),
      );

      const onlineNode = nodes.find((n) => n.status === 'online')?.node ?? nodes[0]?.node;
      if (!onlineNode) return reply.send({ data: [] });

      const storages = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.get<PveStorageStatus[]>(`/nodes/${onlineNode}/storage`),
        ),
      );

      const shaped = storages.map((s) => ({
        id: s.storage,
        type: s.type,
        content: s.content ? s.content.split(',').map((c) => c.trim()) : [],
        shared: Boolean(s.shared),
        enabled: s.active === 1 && s.enabled !== 0,
        nodes: s.nodes ? s.nodes.split(',').map((n) => n.trim()) : null,
        path: s.path ?? null,
        usage:
          s.total != null
            ? {
                totalGB: Math.round((s.total / 1024 / 1024 / 1024) * 10) / 10,
                usedGB: Math.round(((s.used ?? 0) / 1024 / 1024 / 1024) * 10) / 10,
                availGB: Math.round(((s.avail ?? 0) / 1024 / 1024 / 1024) * 10) / 10,
              }
            : null,
      }));

      return reply.send({ data: shaped });
    },
  );

  // GET /clusters/:clusterId/nodes/:node/storage/:storageId/content
  app.get(
    '/:clusterId/nodes/:node/storage/:storageId/content',
    { preHandler: [authenticate, requirePermission('nodes:read')] },
    async (request, reply) => {
      const { clusterId, node, storageId } = request.params as {
        clusterId: string;
        node: string;
        storageId: string;
      };
      const { content } = request.query as { content?: string };

      const items = await enqueue('reads', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.get<PveStorageContent[]>(
            `/nodes/${node}/storage/${storageId}/content`,
            content ? { content } : {},
          ),
        ),
      );

      const shaped = items.map((item) => ({
        volid: item.volid,
        name: item.volid.split('/').pop() ?? item.volid,
        content: item.content,
        format: item.format,
        sizeGB:
          item.size != null ? Math.round((item.size / 1024 / 1024 / 1024) * 100) / 100 : null,
        ctime: item.ctime ? new Date(item.ctime * 1000).toISOString() : null,
        vmid: item.vmid ?? null,
        notes: item.notes ?? null,
      }));

      return reply.send({ data: shaped });
    },
  );

  // POST /clusters/:clusterId/storage
  app.post(
    '/:clusterId/storage',
    { preHandler: [authenticate, requirePermission('clusters:write')] },
    async (request, reply) => {
      const { clusterId } = request.params as { clusterId: string };
      const body = createStorageSchema.parse(request.body);
      await enqueue('creation', () =>
        clusterManager.withFailover(clusterId, (client) => client.post('/storage', body)),
      );
      return reply.status(201).send({ data: { ok: true } });
    },
  );

  // PUT /clusters/:clusterId/storage/:storageId
  app.put(
    '/:clusterId/storage/:storageId',
    { preHandler: [authenticate, requirePermission('clusters:write')] },
    async (request, reply) => {
      const { clusterId, storageId } = request.params as {
        clusterId: string;
        storageId: string;
      };
      const body = updateStorageSchema.parse(request.body);
      await enqueue('creation', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.put(`/storage/${storageId}`, body),
        ),
      );
      return reply.send({ data: { ok: true } });
    },
  );

  // DELETE /clusters/:clusterId/nodes/:node/storage/:storageId/content?volid=...
  app.delete(
    '/:clusterId/nodes/:node/storage/:storageId/content',
    { preHandler: [authenticate, requirePermission('nodes:read')] },
    async (request, reply) => {
      const { clusterId, node, storageId } = request.params as {
        clusterId: string;
        node: string;
        storageId: string;
      };
      const { volid } = request.query as { volid: string };
      await enqueue('lifecycle', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.delete(`/nodes/${node}/storage/${storageId}/content/${encodeURIComponent(volid)}`),
        ),
      );
      return reply.status(204).send();
    },
  );

  // POST /clusters/:clusterId/nodes/:node/storage/:storageId/download-url
  app.post(
    '/:clusterId/nodes/:node/storage/:storageId/download-url',
    { preHandler: [authenticate, requirePermission('clusters:write')] },
    async (request, reply) => {
      const { clusterId, node, storageId } = request.params as {
        clusterId: string;
        node: string;
        storageId: string;
      };
      const { url, filename, content } = request.body as {
        url: string;
        filename: string;
        content: string;
      };
      const upid = await enqueue('creation', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.post(`/nodes/${node}/storage/${storageId}/download_url`, {
            url,
            filename,
            content,
          }),
        ),
      );
      return reply.send({ data: { upid } });
    },
  );

  // POST /clusters/:clusterId/nodes/:node/storage/:storageId/upload
  app.post(
    '/:clusterId/nodes/:node/storage/:storageId/upload',
    { preHandler: [authenticate, requirePermission('clusters:write')] },
    async (request, reply) => {
      const { clusterId, node, storageId } = request.params as {
        clusterId: string;
        node: string;
        storageId: string;
      };

      const data = await request.file({ limits: { fileSize: 20 * 1024 * 1024 * 1024 } });
      if (!data) {
        return reply.status(400).send({ error: { code: 'BAD_REQUEST', message: 'No file uploaded' } });
      }

      const contentType =
        (data.fields['content'] as { value: string } | undefined)?.value ?? 'iso';

      const upid = await enqueue('backup', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.postUpload<string>(
            `/nodes/${node}/storage/${storageId}/upload`,
            data.file as unknown as Readable,
            data.filename,
            data.mimetype,
            contentType,
          ),
        ),
      );

      return reply.send({ data: { upid } });
    },
  );

  // DELETE /clusters/:clusterId/storage/:storageId
  app.delete(
    '/:clusterId/storage/:storageId',
    { preHandler: [authenticate, requirePermission('clusters:delete')] },
    async (request, reply) => {
      const { clusterId, storageId } = request.params as {
        clusterId: string;
        storageId: string;
      };
      await enqueue('lifecycle', () =>
        clusterManager.withFailover(clusterId, (client) =>
          client.delete(`/storage/${storageId}`),
        ),
      );
      return reply.status(204).send();
    },
  );
}
