import type { InventoryFolder, InventoryPlacement } from '@cloud-manager/shared';
import { queryOne, queryMany, execute } from '../pool.js';
import { NotFoundError } from '../../core/errors.js';

// ─── DB Row Types ─────────────────────────────────────────────────────────────

interface DbFolder {
  id: string;
  cluster_id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface DbPlacement {
  id: string;
  cluster_id: string;
  vmid: number;
  folder_id: string | null;
  placed_at: string;
}

// ─── Mappers ──────────────────────────────────────────────────────────────────

function toFolder(row: DbFolder): InventoryFolder {
  return {
    id: row.id,
    clusterId: row.cluster_id,
    parentId: row.parent_id,
    name: row.name,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPlacement(row: DbPlacement): InventoryPlacement {
  return {
    id: row.id,
    clusterId: row.cluster_id,
    vmid: row.vmid,
    folderId: row.folder_id,
    placedAt: row.placed_at,
  };
}

// ─── Folders ──────────────────────────────────────────────────────────────────

export async function listFolders(clusterId: string): Promise<InventoryFolder[]> {
  const rows = await queryMany<DbFolder>(
    'SELECT * FROM inventory_folders WHERE cluster_id = $1 ORDER BY sort_order ASC, name ASC',
    [clusterId],
  );
  return rows.map(toFolder);
}

export async function getFolder(folderId: string): Promise<InventoryFolder> {
  const row = await queryOne<DbFolder>(
    'SELECT * FROM inventory_folders WHERE id = $1',
    [folderId],
  );
  if (!row) throw new NotFoundError('Folder', folderId);
  return toFolder(row);
}

export async function createFolder(
  clusterId: string,
  parentId: string | null,
  name: string,
): Promise<InventoryFolder> {
  const row = await queryOne<DbFolder>(
    `INSERT INTO inventory_folders (cluster_id, parent_id, name)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [clusterId, parentId, name],
  );
  if (!row) throw new Error('Insert did not return a row');
  return toFolder(row);
}

export async function updateFolder(
  folderId: string,
  updates: { name?: string; parentId?: string | null; sortOrder?: number },
): Promise<InventoryFolder> {
  const sets: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (updates.name !== undefined) {
    sets.push(`name = $${idx++}`);
    params.push(updates.name);
  }
  if ('parentId' in updates) {
    sets.push(`parent_id = $${idx++}`);
    params.push(updates.parentId ?? null);
  }
  if (updates.sortOrder !== undefined) {
    sets.push(`sort_order = $${idx++}`);
    params.push(updates.sortOrder);
  }
  sets.push(`updated_at = NOW()`);
  params.push(folderId);

  const row = await queryOne<DbFolder>(
    `UPDATE inventory_folders SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`,
    params,
  );
  if (!row) throw new NotFoundError('Folder', folderId);
  return toFolder(row);
}

export async function deleteFolder(folderId: string): Promise<void> {
  await execute(
    'DELETE FROM inventory_folders WHERE id = $1',
    [folderId],
  );
}

// ─── Placements ───────────────────────────────────────────────────────────────

export async function listPlacements(clusterId: string): Promise<InventoryPlacement[]> {
  const rows = await queryMany<DbPlacement>(
    'SELECT * FROM inventory_vm_placements WHERE cluster_id = $1',
    [clusterId],
  );
  return rows.map(toPlacement);
}

export async function upsertPlacement(
  clusterId: string,
  vmid: number,
  folderId: string | null,
): Promise<InventoryPlacement> {
  const row = await queryOne<DbPlacement>(
    `INSERT INTO inventory_vm_placements (cluster_id, vmid, folder_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (cluster_id, vmid)
     DO UPDATE SET folder_id = EXCLUDED.folder_id, placed_at = NOW()
     RETURNING *`,
    [clusterId, vmid, folderId],
  );
  if (!row) throw new Error('Upsert did not return a row');
  return toPlacement(row);
}
