import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { initPool } from './db/pool.js';
import { runMigrations } from './db/migrate.js';
import { authRoutes } from './api/auth/routes.js';
import { clusterRoutes } from './api/clusters/routes.js';
import { nodeRoutes } from './api/clusters/nodes.js';
import { resourceRoutes } from './api/clusters/resources.js';
import { taskRoutes } from './api/clusters/tasks.js';
import { storageRoutes } from './api/clusters/storage.js';
import { pveNetworkRoutes } from './api/clusters/pve-networks.js';
import { serviceRoutes } from './api/services/routes.js';
import { catalogRoutes } from './api/services/catalog.js';
import { inventoryRoutes } from './api/inventory/routes.js';
import { registerWebSocketServer } from './ws/server.js';
import { registerVncProxy } from './ws/vnc-proxy.js';
import { startResourcePoller, stopResourcePoller } from './ws/resource-poller.js';
import { initClusterConnections } from './core/proxmox/cluster-service.js';
import { pluginRegistry } from './core/paas/plugin-registry.js';
import { recoverInProgressOperations } from './core/paas/recovery.js';
import { buildProxmoxContext } from './core/paas/orchestrator.js';
import type { PaaSError } from './core/errors.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';

async function bootstrap(): Promise<void> {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
    },
  });

  // ─── Plugins ──────────────────────────────────────────────────────────────

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(multipart, {
    limits: { fileSize: 20 * 1024 * 1024 * 1024 }, // 20 GB
  });
  await app.register(cors, {
    origin:
      process.env.NODE_ENV === 'development'
        ? true
        : (process.env.FRONTEND_URL ?? 'http://localhost:5173'),
    credentials: true,
  });
  await app.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
  });
  await app.register(websocket);

  // ─── Error Handler ────────────────────────────────────────────────────────

  app.setErrorHandler((error, _request, reply) => {
    const paasError = error as PaaSError;
    if (paasError.httpStatus && paasError.code) {
      reply.status(paasError.httpStatus).send(paasError.toJSON());
      return;
    }

    // Zod validation errors
    if (error instanceof Error && error.name === 'ZodError') {
      reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: error },
      });
      return;
    }

    app.log.error(error);
    reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    });
  });

  // ─── Routes ───────────────────────────────────────────────────────────────

  app.register(authRoutes, { prefix: '/api/v1/auth' });
  app.register(clusterRoutes, { prefix: '/api/v1/clusters' });
  app.register(nodeRoutes, { prefix: '/api/v1/clusters' });
  app.register(resourceRoutes, { prefix: '/api/v1/clusters' });
  app.register(taskRoutes, { prefix: '/api/v1' });
  app.register(storageRoutes, { prefix: '/api/v1/clusters' });
  app.register(pveNetworkRoutes, { prefix: '/api/v1/clusters' });
  app.register(serviceRoutes, { prefix: '/api/v1/clusters' });
  app.register(catalogRoutes, { prefix: '/api/v1' });
  app.register(inventoryRoutes, { prefix: '/api/v1/inventory' });
  await registerWebSocketServer(app);
  await registerVncProxy(app);

  // ─── Health check ─────────────────────────────────────────────────────────

  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

  // ─── Database ─────────────────────────────────────────────────────────────

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) throw new Error('DATABASE_URL environment variable is required');

  const pool = initPool(dbUrl);
  await runMigrations(pool);

  // ─── Load PaaS plugins ────────────────────────────────────────────────────

  // Resolve the plugins directory relative to this file.
  // In dev (tsx): import.meta.url points to src/index.ts → plugins are at src/plugins
  // In prod (node dist/index.js): import.meta.url points to dist/index.js → plugins are at src/plugins (copied or referenced)
  // The PLUGINS_DIR env var allows overriding for deployment flexibility.
  const pluginsDir =
    process.env.PLUGINS_DIR ??
    new URL('../plugins', import.meta.url).pathname;
  const dummyProxmox = buildProxmoxContext('');
  await pluginRegistry.loadFromDirectory(pluginsDir, {
    coreVersion: '1.0.0',
    proxmox: dummyProxmox,
    logger: {
      info: (msg, meta) => app.log.info(meta ?? {}, msg),
      warn: (msg, meta) => app.log.warn(meta ?? {}, msg),
      error: (msg, meta) => app.log.error(meta ?? {}, msg),
    },
  });

  // ─── Recover in-progress operations from previous run ────────────────────

  await recoverInProgressOperations();

  // ─── Initialize cluster connections & start poller ────────────────────────

  await initClusterConnections();
  startResourcePoller();

  // ─── Start ────────────────────────────────────────────────────────────────

  await app.listen({ port: PORT, host: HOST });
  app.log.info(`Server running on http://${HOST}:${PORT}`);

  // ─── Graceful shutdown ────────────────────────────────────────────────────

  const shutdown = async (signal: string) => {
    app.log.info(`Received ${signal}, shutting down…`);
    stopResourcePoller();
    await app.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('Fatal error during startup:', err);
  process.exit(1);
});
