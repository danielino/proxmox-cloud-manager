import type { Cluster, ClusterDetail } from '@cloud-manager/shared';
import { queryOne, queryMany, execute } from '../pool.js';
import { NotFoundError, ConflictError } from '../../core/errors.js';

interface DbCluster {
  id: string;
  name: string;
  endpoints: Array<{ host: string; port: number }>;
  api_token_id: string;
  api_token_secret: string;
  tls_verify: boolean;
  tls_fingerprint: string | null;
  status: string;
  proxmox_version: string | null;
  node_count?: number;
  created_at: string;
  updated_at: string;
}

function toCluster(row: DbCluster): Cluster {
  return {
    id: row.id,
    name: row.name,
    status: row.status as Cluster['status'],
    proxmoxVersion: row.proxmox_version ?? null,
    nodeCount: row.node_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toClusterDetail(row: DbCluster): ClusterDetail {
  return {
    id: row.id,
    name: row.name,
    endpoints: row.endpoints,
    apiTokenId: row.api_token_id,
    tlsVerify: row.tls_verify,
    tlsFingerprint: row.tls_fingerprint ?? null,
    status: row.status as Cluster['status'],
    proxmoxVersion: row.proxmox_version ?? null,
    nodeCount: row.node_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function insertCluster(params: {
  name: string;
  endpoints: Array<{ host: string; port: number }>;
  apiTokenId: string;
  apiTokenSecret: string;
  tlsVerify: boolean;
  tlsFingerprint?: string;
}): Promise<ClusterDetail> {
  const existing = await queryOne<{ id: string }>('SELECT id FROM clusters WHERE name = $1', [params.name]);
  if (existing) throw new ConflictError(`Cluster '${params.name}' already exists`);

  const row = await queryOne<DbCluster>(
    `INSERT INTO clusters (name, endpoints, api_token_id, api_token_secret, tls_verify, tls_fingerprint, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'disconnected')
     RETURNING *`,
    [
      params.name,
      JSON.stringify(params.endpoints),
      params.apiTokenId,
      params.apiTokenSecret,
      params.tlsVerify,
      params.tlsFingerprint ?? null,
    ],
  );
  return toClusterDetail(row!);
}

export async function getClusterById(id: string): Promise<ClusterDetail> {
  const row = await queryOne<DbCluster>('SELECT * FROM clusters WHERE id = $1', [id]);
  if (!row) throw new NotFoundError('Cluster', id);
  return toClusterDetail(row);
}

export async function getClusterSecrets(id: string): Promise<{
  apiTokenId: string;
  apiTokenSecret: string;
  endpoints: Array<{ host: string; port: number }>;
  tlsVerify: boolean;
  tlsFingerprint?: string;
}> {
  const row = await queryOne<DbCluster>('SELECT * FROM clusters WHERE id = $1', [id]);
  if (!row) throw new NotFoundError('Cluster', id);
  return {
    apiTokenId: row.api_token_id,
    apiTokenSecret: row.api_token_secret,
    endpoints: row.endpoints,
    tlsVerify: row.tls_verify,
    tlsFingerprint: row.tls_fingerprint ?? undefined,
  };
}

export async function listClusters(userId?: string): Promise<Cluster[]> {
  // If userId provided, filter to clusters accessible to user
  const sql = userId
    ? `SELECT c.*, 0 AS node_count FROM clusters c
       INNER JOIN user_cluster_access uca ON uca.cluster_id = c.id
       WHERE uca.user_id = $1
       ORDER BY c.created_at ASC`
    : `SELECT *, 0 AS node_count FROM clusters ORDER BY created_at ASC`;

  const rows = await queryMany<DbCluster>(sql, userId ? [userId] : undefined);
  return rows.map(toCluster);
}

export async function updateClusterStatus(
  id: string,
  status: string,
  proxmoxVersion?: string,
): Promise<void> {
  await execute(
    `UPDATE clusters SET status = $2, proxmox_version = COALESCE($3, proxmox_version), updated_at = NOW()
     WHERE id = $1`,
    [id, status, proxmoxVersion ?? null],
  );
}

export async function deleteCluster(id: string): Promise<void> {
  const row = await queryOne<{ id: string }>('SELECT id FROM clusters WHERE id = $1', [id]);
  if (!row) throw new NotFoundError('Cluster', id);
  await execute('DELETE FROM clusters WHERE id = $1', [id]);
}

export async function grantClusterAccess(userId: string, clusterId: string): Promise<void> {
  await execute(
    `INSERT INTO user_cluster_access (user_id, cluster_id)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [userId, clusterId],
  );
}
