import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { inventoryKeys } from '@/lib/query-keys';
import type { InventoryFolder, InventoryPlacement } from '@cloud-manager/shared';

// ─── Queries ──────────────────────────────────────────────────────────────────

export function useInventoryFolders(clusterId: string) {
  return useQuery({
    queryKey: inventoryKeys.folders(clusterId),
    queryFn: () => apiClient.get<InventoryFolder[]>(`/inventory/${clusterId}/folders`),
    enabled: !!clusterId,
  });
}

export function useInventoryPlacements(clusterId: string) {
  return useQuery({
    queryKey: inventoryKeys.placements(clusterId),
    queryFn: () => apiClient.get<InventoryPlacement[]>(`/inventory/${clusterId}/placements`),
    enabled: !!clusterId,
  });
}

// ─── Mutations ────────────────────────────────────────────────────────────────

export function useCreateFolder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clusterId, name, parentId }: { clusterId: string; name: string; parentId?: string | null }) =>
      apiClient.post<InventoryFolder>(`/inventory/${clusterId}/folders`, { name, parentId }),
    onSuccess: (_data, { clusterId }) => {
      qc.invalidateQueries({ queryKey: inventoryKeys.folders(clusterId) });
    },
  });
}

export function useUpdateFolder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clusterId,
      folderId,
      name,
      parentId,
      sortOrder,
    }: {
      clusterId: string;
      folderId: string;
      name?: string;
      parentId?: string | null;
      sortOrder?: number;
    }) =>
      apiClient.put<InventoryFolder>(`/inventory/${clusterId}/folders/${folderId}`, {
        name,
        parentId,
        sortOrder,
      }),
    onSuccess: (_data, { clusterId }) => {
      qc.invalidateQueries({ queryKey: inventoryKeys.folders(clusterId) });
    },
  });
}

export function useDeleteFolder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clusterId, folderId }: { clusterId: string; folderId: string }) =>
      apiClient.delete<void>(`/inventory/${clusterId}/folders/${folderId}`),
    onSuccess: (_data, { clusterId }) => {
      qc.invalidateQueries({ queryKey: inventoryKeys.folders(clusterId) });
    },
  });
}

export function useMoveVm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clusterId,
      vmid,
      folderId,
    }: {
      clusterId: string;
      vmid: number;
      folderId: string | null;
    }) =>
      apiClient.put<InventoryPlacement>(`/inventory/${clusterId}/placements/${vmid}`, { folderId }),
    onSuccess: (_data, { clusterId }) => {
      qc.invalidateQueries({ queryKey: inventoryKeys.placements(clusterId) });
    },
  });
}
