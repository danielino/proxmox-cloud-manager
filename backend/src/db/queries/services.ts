import type { PaaSService, PaaSServiceDetail, PaaSReplica, ServiceState, ResourceSpec } from '@cloud-manager/shared';
import { queryOne, queryMany, execute } from '../pool.js';
import { NotFoundError, ConflictError } from '../../core/errors.js';

// ─── DB Row Types ─────────────────────────────────────────────────────────────

export interface DbPaaSService {
  id: string;
  name: string;
  cluster_id: string;
  plugin_type: string;
  plugin_version: string;
  state: ServiceState;
  network_id: string | null;
  node_name: string;
  proxmox_vmid: number | null;
  proxmox_type: 'qemu' | 'lxc';
  config: Record<string, unknown>;
  resources: ResourceSpec;
  endpoint: string | null;
  credentials: Record<string, string> | null;
  ip_address: string | null;
  operation_id: string | null;
  created_at: string;
  updated_at: string;
  destroyed_at: string | null;
}

interface DbPaaSReplica {
  id: string;
  service_id: string;
  role: 'primary' | 'replica' | 'arbiter';
  node_name: string;
  proxmox_vmid: number;
  ip_address: string | null;
  state: string;
  created_at: string;
}

// ─── Allowed actions per state ────────────────────────────────────────────────

function allowedActionsForState(state: ServiceState): string[] {
  switch (state) {
    case 'running':
      return ['stop', 'scale', 'backup', 'destroy'];
    case 'stopped':
      return ['start', 'destroy'];
    case 'error':
      return ['destroy'];
    case 'destroyed':
      return [];
    default:
      return [];
  }
}

// ─── Mappers ──────────────────────────────────────────────────────────────────

function toReplica(row: DbPaaSReplica): PaaSReplica {
  return {
    id: row.id,
    serviceId: row.service_id,
    role: row.role,
    nodeName: row.node_name,
    proxmoxVmid: row.proxmox_vmid,
    ipAddress: row.ip_address ?? null,
    state: row.state as PaaSReplica['state'],
    createdAt: row.created_at,
  };
}

export function toPaaSService(row: DbPaaSService): PaaSService {
  return {
    id: row.id,
    name: row.name,
    clusterId: row.cluster_id,
    pluginType: row.plugin_type,
    pluginVersion: row.plugin_version,
    state: row.state,
    networkId: row.network_id ?? null,
    networkName: null, // network name resolution handled at API layer when networks are implemented
    nodeName: row.node_name,
    proxmoxVmid: row.proxmox_vmid ?? null,
    proxmoxType: row.proxmox_type,
    endpoint: row.endpoint ?? null,
    ipAddress: row.ip_address ?? null,
    resources: row.resources,
    allowedActions: allowedActionsForState(row.state),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPaaSServiceDetail(row: DbPaaSService, replicas: PaaSReplica[]): PaaSServiceDetail {
  return {
    ...toPaaSService(row),
    config: row.config,
    credentials: row.credentials ?? null,
    replicas,
  };
}

// ─── Queries ──────────────────────────────────────────────────────────────────

export async function createService(data: {
  name: string;
  clusterId: string;
  pluginType: string;
  pluginVersion: string;
  nodeName: string;
  resources: ResourceSpec;
  config: Record<string, unknown>;
}): Promise<PaaSServiceDetail> {
  const row = await queryOne<DbPaaSService>(
    `INSERT INTO paas_services
       (name, cluster_id, plugin_type, plugin_version, node_name, resources, config)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      data.name,
      data.clusterId,
      data.pluginType,
      data.pluginVersion,
      data.nodeName,
      JSON.stringify(data.resources),
      JSON.stringify(data.config),
    ],
  );

  if (!row) {
    throw new Error('Failed to create service: no row returned');
  }

  return toPaaSServiceDetail(row, []);
}

export async function getService(id: string): Promise<PaaSServiceDetail> {
  const row = await queryOne<DbPaaSService>(
    `SELECT * FROM paas_services WHERE id = $1`,
    [id],
  );

  if (!row) {
    throw new NotFoundError('Service', id);
  }

  const replicaRows = await queryMany<DbPaaSReplica>(
    `SELECT * FROM paas_replicas WHERE service_id = $1 ORDER BY created_at ASC`,
    [id],
  );

  return toPaaSServiceDetail(row, replicaRows.map(toReplica));
}

export async function getServiceByName(clusterId: string, name: string): Promise<PaaSService | null> {
  const row = await queryOne<DbPaaSService>(
    `SELECT * FROM paas_services WHERE cluster_id = $1 AND name = $2`,
    [clusterId, name],
  );

  return row ? toPaaSService(row) : null;
}

export async function listServices(
  clusterId: string,
  filters?: { state?: ServiceState; pluginType?: string },
): Promise<PaaSService[]> {
  const conditions: string[] = ['cluster_id = $1'];
  const params: unknown[] = [clusterId];
  let idx = 2;

  if (filters?.state) {
    conditions.push(`state = $${idx++}`);
    params.push(filters.state);
  }

  if (filters?.pluginType) {
    conditions.push(`plugin_type = $${idx++}`);
    params.push(filters.pluginType);
  }

  const where = conditions.join(' AND ');
  const rows = await queryMany<DbPaaSService>(
    `SELECT * FROM paas_services WHERE ${where} ORDER BY created_at DESC`,
    params,
  );

  return rows.map(toPaaSService);
}

export async function updateServiceState(
  id: string,
  state: ServiceState,
  extra?: {
    endpoint?: string;
    credentials?: Record<string, string>;
    ipAddress?: string;
    proxmoxVmid?: number;
    operationId?: string | null;
    destroyedAt?: Date;
  },
): Promise<void> {
  const sets: string[] = ['state = $2', 'updated_at = NOW()'];
  const params: unknown[] = [id, state];
  let idx = 3;

  if (extra?.endpoint !== undefined) {
    sets.push(`endpoint = $${idx++}`);
    params.push(extra.endpoint);
  }

  if (extra?.credentials !== undefined) {
    sets.push(`credentials = $${idx++}`);
    params.push(JSON.stringify(extra.credentials));
  }

  if (extra?.ipAddress !== undefined) {
    sets.push(`ip_address = $${idx++}`);
    params.push(extra.ipAddress);
  }

  if (extra?.proxmoxVmid !== undefined) {
    sets.push(`proxmox_vmid = $${idx++}`);
    params.push(extra.proxmoxVmid);
  }

  if (extra?.operationId !== undefined) {
    sets.push(`operation_id = $${idx++}`);
    params.push(extra.operationId);
  }

  if (extra?.destroyedAt !== undefined) {
    sets.push(`destroyed_at = $${idx++}`);
    params.push(extra.destroyedAt.toISOString());
  }

  await execute(
    `UPDATE paas_services SET ${sets.join(', ')} WHERE id = $1`,
    params,
  );
}

export async function updateServiceResources(id: string, resources: ResourceSpec): Promise<void> {
  await execute(
    `UPDATE paas_services SET resources = $2, updated_at = NOW() WHERE id = $1`,
    [id, JSON.stringify(resources)],
  );
}

export async function createReplica(data: {
  serviceId: string;
  role: 'primary' | 'replica' | 'arbiter';
  nodeName: string;
  proxmoxVmid: number;
  ipAddress?: string;
}): Promise<PaaSReplica> {
  const row = await queryOne<DbPaaSReplica>(
    `INSERT INTO paas_replicas (service_id, role, node_name, proxmox_vmid, ip_address)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [data.serviceId, data.role, data.nodeName, data.proxmoxVmid, data.ipAddress ?? null],
  );

  if (!row) {
    throw new Error('Failed to create replica: no row returned');
  }

  return toReplica(row);
}

export async function getServiceReplicas(serviceId: string): Promise<PaaSReplica[]> {
  const rows = await queryMany<DbPaaSReplica>(
    `SELECT * FROM paas_replicas WHERE service_id = $1 ORDER BY created_at ASC`,
    [serviceId],
  );

  return rows.map(toReplica);
}
