import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { signToken } from '../../core/auth/jwt.js';
import { authenticate } from '../../core/auth/rbac.js';
import {
  authenticateLocal,
  getUserById,
} from '../../core/auth/user-service.js';

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  // POST /auth/login
  app.post('/login', async (request, reply) => {
    const body = loginSchema.parse(request.body);
    const user = await authenticateLocal(body.username, body.password);
    const { token, expiresAt } = signToken({
      sub: user.id,
      username: user.username,
      role: user.role,
    });
    return reply.send({ data: { token, user, expiresAt } });
  });

  // POST /auth/refresh
  app.post('/refresh', { preHandler: [authenticate] }, async (request, reply) => {
    const { token, expiresAt } = signToken({
      sub: request.user.sub,
      username: request.user.username,
      role: request.user.role,
    });
    return reply.send({ data: { token, expiresAt } });
  });

  // GET /auth/me
  app.get('/me', { preHandler: [authenticate] }, async (request, reply) => {
    const user = await getUserById(request.user.sub);
    return reply.send({ data: user });
  });
}
