import type { VirtualNetwork, NetworkState, IpUsage } from '@cloud-manager/shared';
import { queryOne, queryMany, execute } from '../pool.js';
import { NotFoundError } from '../../core/errors.js';

// ─── DB Row Types ─────────────────────────────────────────────────────────────

interface DbVirtualNetwork {
  id: string;
  name: string;
  cluster_id: string;
  cidr: string;
  gateway: string;
  vni: number;
  pve_zone_id: string;
  pve_vnet_id: string;
  dhcp_enabled: boolean;
  dhcp_range_start: string | null;
  dhcp_range_end: string | null;
  state: NetworkState;
  created_at: Date;
  updated_at: Date;
  service_count?: string;
  allocated_count?: string;
  total_ips?: string;
}

// ─── CIDR helpers ─────────────────────────────────────────────────────────────

function parsePrefixLength(cidr: string): number {
  const parts = cidr.split('/');
  return parts.length === 2 ? parseInt(parts[1] ?? '32', 10) : 32;
}

function computeTotalUsable(cidr: string): number {
  const prefix = parsePrefixLength(cidr);
  const totalAddresses = Math.pow(2, 32 - prefix);
  // subtract network, gateway, broadcast
  return Math.max(0, totalAddresses - 3);
}

// ─── Mapper ───────────────────────────────────────────────────────────────────

function toVirtualNetwork(row: DbVirtualNetwork): VirtualNetwork {
  const total = row.total_ips !== undefined
    ? parseInt(row.total_ips, 10)
    : computeTotalUsable(row.cidr);

  const allocated = row.allocated_count !== undefined
    ? parseInt(row.allocated_count, 10)
    : 0;

  const ipUsage: IpUsage = {
    total,
    allocated,
    available: Math.max(0, total - allocated),
  };

  return {
    id: row.id,
    name: row.name,
    clusterId: row.cluster_id,
    cidr: row.cidr,
    gateway: row.gateway,
    vni: row.vni,
    dhcpEnabled: row.dhcp_enabled,
    state: row.state,
    serviceCount: row.service_count !== undefined ? parseInt(row.service_count, 10) : 0,
    ipUsage,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

// ─── Queries ──────────────────────────────────────────────────────────────────

export async function createNetwork(data: {
  name: string;
  clusterId: string;
  cidr: string;
  gateway: string;
  vni: number;
  pveZoneId: string;
  pveVnetId: string;
}): Promise<VirtualNetwork> {
  const row = await queryOne<DbVirtualNetwork>(
    `INSERT INTO virtual_networks
       (name, cluster_id, cidr, gateway, vni, pve_zone_id, pve_vnet_id)
     VALUES ($1, $2, $3::cidr, $4::inet, $5, $6, $7)
     RETURNING *`,
    [
      data.name,
      data.clusterId,
      data.cidr,
      data.gateway,
      data.vni,
      data.pveZoneId,
      data.pveVnetId,
    ],
  );

  if (!row) {
    throw new Error('Failed to create network: no row returned');
  }

  return toVirtualNetwork(row);
}

export async function getNetwork(id: string): Promise<VirtualNetwork> {
  const row = await queryOne<DbVirtualNetwork>(
    `SELECT n.*,
       COALESCE(sc.cnt, 0)::text AS service_count,
       COALESCE(ia.allocated_cnt, 0)::text AS allocated_count
     FROM virtual_networks n
     LEFT JOIN (
       SELECT network_id, COUNT(*) AS cnt
       FROM paas_services
       WHERE destroyed_at IS NULL
       GROUP BY network_id
     ) sc ON sc.network_id = n.id
     LEFT JOIN (
       SELECT network_id, COUNT(*) AS allocated_cnt
       FROM ip_allocations
       WHERE state = 'allocated'
       GROUP BY network_id
     ) ia ON ia.network_id = n.id
     WHERE n.id = $1`,
    [id],
  );

  if (!row) {
    throw new NotFoundError('VirtualNetwork', id);
  }

  return toVirtualNetwork(row);
}

export async function listNetworks(clusterId: string): Promise<VirtualNetwork[]> {
  const rows = await queryMany<DbVirtualNetwork>(
    `SELECT n.*,
       COALESCE(sc.cnt, 0)::text AS service_count,
       COALESCE(ia.allocated_cnt, 0)::text AS allocated_count
     FROM virtual_networks n
     LEFT JOIN (
       SELECT network_id, COUNT(*) AS cnt
       FROM paas_services
       WHERE destroyed_at IS NULL
       GROUP BY network_id
     ) sc ON sc.network_id = n.id
     LEFT JOIN (
       SELECT network_id, COUNT(*) AS allocated_cnt
       FROM ip_allocations
       WHERE state = 'allocated'
       GROUP BY network_id
     ) ia ON ia.network_id = n.id
     WHERE n.cluster_id = $1
     ORDER BY n.created_at ASC`,
    [clusterId],
  );

  return rows.map(toVirtualNetwork);
}

export async function updateNetworkState(id: string, state: NetworkState): Promise<void> {
  await execute(
    `UPDATE virtual_networks SET state = $2, updated_at = NOW() WHERE id = $1`,
    [id, state],
  );
}

export async function deleteNetwork(id: string): Promise<void> {
  await execute(`DELETE FROM virtual_networks WHERE id = $1`, [id]);
}

export async function checkCidrOverlap(
  clusterId: string,
  cidr: string,
  excludeId?: string,
): Promise<{ overlaps: boolean; conflictsWith?: string }> {
  const row = await queryOne<{ id: string; cidr: string } | undefined>(
    `SELECT id, cidr::text
     FROM virtual_networks
     WHERE cluster_id = $1
       AND id != COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
       AND (cidr >>= $2::cidr OR cidr <<= $2::cidr)
     LIMIT 1`,
    [clusterId, cidr, excludeId ?? null],
  );

  if (!row) {
    return { overlaps: false };
  }

  return { overlaps: true, conflictsWith: row.cidr };
}

export async function getNetworkByName(
  clusterId: string,
  name: string,
): Promise<VirtualNetwork | null> {
  const row = await queryOne<DbVirtualNetwork>(
    `SELECT * FROM virtual_networks WHERE cluster_id = $1 AND name = $2`,
    [clusterId, name],
  );

  return row ? toVirtualNetwork(row) : null;
}

export async function getNetworkServiceCount(networkId: string): Promise<number> {
  const row = await queryOne<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM paas_services
     WHERE network_id = $1 AND destroyed_at IS NULL`,
    [networkId],
  );

  return row ? parseInt(row.count, 10) : 0;
}
