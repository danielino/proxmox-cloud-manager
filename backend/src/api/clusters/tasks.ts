import type { FastifyInstance } from 'fastify';
import { authenticate } from '../../core/auth/rbac.js';

// Shared task store — in production this would be a DB table
export const taskStore = new Map<string, {
  taskId: string;
  upid: string;
  status: 'running' | 'completed' | 'failed';
  progress: number;
  log: string[];
}>();

export async function taskRoutes(app: FastifyInstance): Promise<void> {
  // GET /tasks/:taskId
  app.get(
    '/tasks/:taskId',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      const task = taskStore.get(taskId);

      if (!task) {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: `Task ${taskId} not found` } });
      }

      return reply.send({
        data: {
          taskId: task.taskId,
          upid: task.upid,
          status: task.status,
          progress: task.progress,
          log: task.log,
        },
      });
    },
  );
}
