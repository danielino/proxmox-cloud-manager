import type { AuditLogEntry } from '@cloud-manager/shared';
import { queryOne, queryMany, execute } from '../../db/pool.js';
import type { AuditLogQuery } from '@cloud-manager/shared';

interface DbAuditLogEntry {
  id: string;
  user_id: string | null;
  username: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  resource_name: string | null;
  cluster_id: string | null;
  details: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

function toEntry(row: DbAuditLogEntry): AuditLogEntry {
  return {
    id: row.id,
    userId: row.user_id ?? null,
    username: row.username,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id ?? null,
    resourceName: row.resource_name ?? null,
    clusterId: row.cluster_id ?? null,
    details: row.details ?? null,
    ipAddress: row.ip_address ?? null,
    userAgent: row.user_agent ?? null,
    createdAt: row.created_at,
  };
}

export interface LogActionParams {
  userId?: string;
  username: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  resourceName?: string;
  clusterId?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

export async function logAction(params: LogActionParams): Promise<void> {
  await execute(
    `INSERT INTO audit_log_entries
       (user_id, username, action, resource_type, resource_id, resource_name,
        cluster_id, details, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      params.userId ?? null,
      params.username,
      params.action,
      params.resourceType,
      params.resourceId ?? null,
      params.resourceName ?? null,
      params.clusterId ?? null,
      params.details ? JSON.stringify(params.details) : null,
      params.ipAddress ?? null,
      params.userAgent ?? null,
    ],
  );
}

export async function queryAuditLog(
  query: AuditLogQuery,
): Promise<{ entries: AuditLogEntry[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (query.userId) {
    conditions.push(`user_id = $${idx++}`);
    params.push(query.userId);
  }
  if (query.action) {
    conditions.push(`action ILIKE $${idx++}`);
    params.push(`%${query.action}%`);
  }
  if (query.resourceType) {
    conditions.push(`resource_type = $${idx++}`);
    params.push(query.resourceType);
  }
  if (query.from) {
    conditions.push(`created_at >= $${idx++}`);
    params.push(query.from);
  }
  if (query.to) {
    conditions.push(`created_at <= $${idx++}`);
    params.push(query.to);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = query.limit ?? 50;
  const offset = query.offset ?? 0;

  const countRow = await queryOne<{ count: string }>(
    `SELECT COUNT(*) AS count FROM audit_log_entries ${where}`,
    params,
  );
  const total = parseInt(countRow?.count ?? '0', 10);

  const rows = await queryMany<DbAuditLogEntry>(
    `SELECT * FROM audit_log_entries ${where}
     ORDER BY created_at DESC
     LIMIT $${idx++} OFFSET $${idx++}`,
    [...params, limit, offset],
  );

  return { entries: rows.map(toEntry), total };
}
