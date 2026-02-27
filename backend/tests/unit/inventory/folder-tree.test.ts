import { describe, it, expect } from 'vitest';
import type { InventoryFolder } from '@cloud-manager/shared';

// ─── Pure helper re-implemented for testing ───────────────────────────────────
// This mirrors the client-side buildFolderTree and the sort logic in listFolders.

function buildFolderTree(
  folders: InventoryFolder[],
  parentId: string | null,
): InventoryFolder[] {
  return folders
    .filter((f) => f.parentId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

// ─── Test data ────────────────────────────────────────────────────────────────

function makeFolder(overrides: Partial<InventoryFolder> & { id: string; name: string }): InventoryFolder {
  return {
    clusterId: 'cluster-1',
    parentId: null,
    sortOrder: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('buildFolderTree', () => {
  it('returns empty array when no folders exist', () => {
    expect(buildFolderTree([], null)).toEqual([]);
  });

  it('returns only root folders (parentId = null)', () => {
    const folders: InventoryFolder[] = [
      makeFolder({ id: 'f1', name: 'Alpha' }),
      makeFolder({ id: 'f2', name: 'Beta', parentId: 'f1' }),
    ];
    const roots = buildFolderTree(folders, null);
    expect(roots).toHaveLength(1);
    expect(roots[0].id).toBe('f1');
  });

  it('returns children of a given parent', () => {
    const folders: InventoryFolder[] = [
      makeFolder({ id: 'f1', name: 'Root' }),
      makeFolder({ id: 'f2', name: 'Child A', parentId: 'f1' }),
      makeFolder({ id: 'f3', name: 'Child B', parentId: 'f1' }),
    ];
    const children = buildFolderTree(folders, 'f1');
    expect(children.map((f) => f.id)).toEqual(['f2', 'f3']);
  });

  it('sorts by sortOrder ascending', () => {
    const folders: InventoryFolder[] = [
      makeFolder({ id: 'f1', name: 'Second', sortOrder: 2 }),
      makeFolder({ id: 'f2', name: 'First', sortOrder: 1 }),
    ];
    const sorted = buildFolderTree(folders, null);
    expect(sorted.map((f) => f.id)).toEqual(['f2', 'f1']);
  });

  it('uses name as secondary sort key when sortOrder ties', () => {
    const folders: InventoryFolder[] = [
      makeFolder({ id: 'f1', name: 'Zebra', sortOrder: 0 }),
      makeFolder({ id: 'f2', name: 'Apple', sortOrder: 0 }),
    ];
    const sorted = buildFolderTree(folders, null);
    expect(sorted.map((f) => f.name)).toEqual(['Apple', 'Zebra']);
  });

  it('handles multiple nesting levels independently', () => {
    const folders: InventoryFolder[] = [
      makeFolder({ id: 'root', name: 'Root' }),
      makeFolder({ id: 'l2a', name: 'L2-A', parentId: 'root', sortOrder: 1 }),
      makeFolder({ id: 'l2b', name: 'L2-B', parentId: 'root', sortOrder: 0 }),
      makeFolder({ id: 'l3', name: 'L3', parentId: 'l2a' }),
    ];
    const roots = buildFolderTree(folders, null);
    expect(roots).toHaveLength(1);

    const l2 = buildFolderTree(folders, 'root');
    expect(l2.map((f) => f.id)).toEqual(['l2b', 'l2a']); // sorted by sortOrder

    const l3 = buildFolderTree(folders, 'l2a');
    expect(l3).toHaveLength(1);
    expect(l3[0].id).toBe('l3');
  });
});
