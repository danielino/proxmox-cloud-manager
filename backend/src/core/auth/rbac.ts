import type { FastifyRequest, FastifyReply } from 'fastify';
import type { UserRole } from '@cloud-manager/shared';
import { ForbiddenError, UnauthorizedError } from '../errors.js';
import { verifyToken, type JwtPayload } from './jwt.js';

// ─── Permission Matrix ─────────────────────────────────────────────────────

export type Permission =
  | 'clusters:read'
  | 'clusters:write'
  | 'clusters:delete'
  | 'nodes:read'
  | 'vms:read'
  | 'vms:action'
  | 'services:read'
  | 'services:write'
  | 'services:delete'
  | 'services:scale'
  | 'catalog:read'
  | 'networks:read'
  | 'networks:write'
  | 'networks:delete'
  | 'firewall:read'
  | 'firewall:write'
  | 'firewall:delete'
  | 'monitoring:read'
  | 'alerts:write'
  | 'users:read'
  | 'users:write'
  | 'audit:read';

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  admin: [
    'clusters:read', 'clusters:write', 'clusters:delete',
    'nodes:read',
    'vms:read', 'vms:action',
    'services:read', 'services:write', 'services:delete', 'services:scale',
    'catalog:read',
    'networks:read', 'networks:write', 'networks:delete',
    'firewall:read', 'firewall:write', 'firewall:delete',
    'monitoring:read', 'alerts:write',
    'users:read', 'users:write',
    'audit:read',
  ],
  operator: [
    'clusters:read',
    'nodes:read',
    'vms:read', 'vms:action',
    'services:read', 'services:write', 'services:scale',
    'catalog:read',
    'networks:read', 'networks:write',
    'firewall:read', 'firewall:write',
    'monitoring:read', 'alerts:write',
    'users:read',
    'audit:read',
  ],
  developer: [
    'clusters:read',
    'nodes:read',
    'vms:read',
    'services:read',
    'catalog:read',
    'networks:read',
    'firewall:read',
    'monitoring:read',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

// ─── Fastify Decorators ────────────────────────────────────────────────────

declare module 'fastify' {
  interface FastifyRequest {
    user: JwtPayload;
  }
}

export async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const authHeader = request.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    throw new UnauthorizedError();
  }
  const token = authHeader.slice(7);
  request.user = verifyToken(token);
}

export function requirePermission(permission: Permission) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    if (!request.user) throw new UnauthorizedError();
    if (!hasPermission(request.user.role, permission)) {
      throw new ForbiddenError(permission);
    }
  };
}
