import type { IPAllocation } from '@cloud-manager/shared';
import { queryOne, queryMany, execute } from '../pool.js';
import { ConflictError } from '../../core/errors.js';

// ─── DB Row Type ──────────────────────────────────────────────────────────────

interface DbIpAllocation {
  id: string;
  network_id: string;
  ip_address: string;
  mac_address: string | null;
  resource_type: 'gateway' | 'paas_service' | 'replica' | 'reserved';
  resource_id: string | null;
  state: 'allocated' | 'released';
  allocated_at: Date;
  released_at: Date | null;
}

// ─── Mapper ───────────────────────────────────────────────────────────────────

function toIPAllocation(row: DbIpAllocation): IPAllocation {
  return {
    id: row.id,
    networkId: row.network_id,
    ipAddress: row.ip_address,
    macAddress: row.mac_address ?? null,
    resourceType: row.resource_type,
    resourceId: row.resource_id ?? null,
    state: row.state,
    allocatedAt: row.allocated_at instanceof Date ? row.allocated_at.toISOString() : String(row.allocated_at),
    releasedAt: row.released_at
      ? (row.released_at instanceof Date ? row.released_at.toISOString() : String(row.released_at))
      : null,
  };
}

// ─── Queries ──────────────────────────────────────────────────────────────────

export async function allocateIp(data: {
  networkId: string;
  ipAddress: string;
  resourceType: 'gateway' | 'paas_service' | 'replica' | 'reserved';
  resourceId?: string;
  macAddress?: string;
}): Promise<IPAllocation> {
  const row = await queryOne<DbIpAllocation>(
    `INSERT INTO ip_allocations (network_id, ip_address, resource_type, resource_id, mac_address)
     VALUES ($1, $2::inet, $3, $4, $5)
     ON CONFLICT (network_id, ip_address) DO NOTHING
     RETURNING *`,
    [
      data.networkId,
      data.ipAddress,
      data.resourceType,
      data.resourceId ?? null,
      data.macAddress ?? null,
    ],
  );

  if (!row) {
    throw new ConflictError(
      `IP address '${data.ipAddress}' is already allocated in this network`,
    );
  }

  return toIPAllocation(row);
}

export async function releaseIp(networkId: string, ipAddress: string): Promise<void> {
  await execute(
    `UPDATE ip_allocations
     SET state = 'released', released_at = NOW()
     WHERE network_id = $1 AND ip_address = $2::inet AND state = 'allocated'`,
    [networkId, ipAddress],
  );
}

export async function listAllocations(networkId: string): Promise<IPAllocation[]> {
  const rows = await queryMany<DbIpAllocation>(
    `SELECT * FROM ip_allocations WHERE network_id = $1 ORDER BY allocated_at ASC`,
    [networkId],
  );

  return rows.map(toIPAllocation);
}

export async function listAllocatedIps(networkId: string): Promise<string[]> {
  const rows = await queryMany<{ ip_address: string }>(
    `SELECT ip_address::text AS ip_address
     FROM ip_allocations
     WHERE network_id = $1 AND state = 'allocated'`,
    [networkId],
  );

  return rows.map((r) => r.ip_address);
}

export async function getAllocatedIpCount(networkId: string): Promise<number> {
  const row = await queryOne<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM ip_allocations
     WHERE network_id = $1 AND state = 'allocated'`,
    [networkId],
  );

  return row ? parseInt(row.count, 10) : 0;
}

export async function releaseResourceIps(resourceId: string): Promise<void> {
  await execute(
    `UPDATE ip_allocations
     SET state = 'released', released_at = NOW()
     WHERE resource_id = $1 AND state = 'allocated'`,
    [resourceId],
  );
}
