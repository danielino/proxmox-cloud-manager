import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { clusterKeys, storageKeys, pveNetworkKeys } from '@/lib/query-keys';
import type {
  Cluster,
  ClusterDetail,
  CreateClusterRequest,
  VmActionRequest,
  VmActionResponse,
} from '@cloud-manager/shared';

// ─── Clusters ─────────────────────────────────────────────────────────────

export function useClusters() {
  return useQuery({
    queryKey: clusterKeys.all,
    queryFn: () => apiClient.get<Cluster[]>('/clusters'),
  });
}

export function useCluster(id: string) {
  return useQuery({
    queryKey: clusterKeys.detail(id),
    queryFn: () => apiClient.get<ClusterDetail>(`/clusters/${id}`),
    enabled: !!id,
  });
}

export function useCreateCluster() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateClusterRequest) =>
      apiClient.post<ClusterDetail>('/clusters', data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: clusterKeys.all });
    },
  });
}

export function useDeleteCluster() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiClient.delete<void>(`/clusters/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: clusterKeys.all });
    },
  });
}

// ─── Nodes ────────────────────────────────────────────────────────────────

export interface NodeInfo {
  name: string;
  status: string;
  cpu: { total: number; usage: number };
  memory: { totalMB: number; usedMB: number };
  storage: { totalGB: number; usedGB: number };
  uptime: number;
}

export function useNodes(clusterId: string) {
  return useQuery({
    queryKey: clusterKeys.nodes(clusterId),
    queryFn: () => apiClient.get<NodeInfo[]>(`/clusters/${clusterId}/nodes`),
    enabled: !!clusterId,
    refetchInterval: 30_000,
  });
}

export function useNodeMetrics(clusterId: string, nodeName: string, timeframe = '1h') {
  return useQuery({
    queryKey: clusterKeys.nodeMetrics(clusterId, nodeName, timeframe),
    queryFn: () =>
      apiClient.get(`/clusters/${clusterId}/nodes/${nodeName}/metrics`, { timeframe }),
    enabled: !!clusterId && !!nodeName,
  });
}

// ─── Resources (VMs/Containers) ───────────────────────────────────────────

export interface VmResource {
  id: string;
  vmid: number;
  type: 'vm' | 'container';
  name: string;
  node: string;
  status: string;
  cpu: { usage: number; total: number };
  memory: { usedMB: number; totalMB: number };
  uptime: number;
}

export function useResources(clusterId: string) {
  return useQuery({
    queryKey: clusterKeys.resources(clusterId),
    queryFn: () => apiClient.get<VmResource[]>(`/clusters/${clusterId}/resources`),
    enabled: !!clusterId,
    refetchInterval: 15_000,
  });
}

export function useVmAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clusterId,
      vmid,
      action,
    }: {
      clusterId: string;
      vmid: number;
      action: VmActionRequest;
    }) =>
      apiClient.post<VmActionResponse>(
        `/clusters/${clusterId}/vms/${vmid}/action`,
        action,
      ),
    onSuccess: (_data, { clusterId, vmid }) => {
      // Proxmox actions are async (UPID) — wait briefly before refetching
      setTimeout(() => {
        void qc.invalidateQueries({ queryKey: clusterKeys.resources(clusterId) });
        void qc.invalidateQueries({ queryKey: clusterKeys.vmDetail(clusterId, vmid) });
      }, 2_000);
    },
  });
}

// ─── VM Detail ────────────────────────────────────────────────────────────

export interface VmDisk {
  id: string;
  storage: string;
  size: string;
  type: string;
  cache?: string;
  iothread?: boolean;
  ssd?: boolean;
  backup?: boolean;
  discard?: boolean;
}

export interface VmNet {
  id: string;
  model: string;
  bridge: string;
  mac: string;
  firewall?: boolean;
  tag?: number;
  rate?: number;
}

export interface VmCdrom {
  id: string;
  file: string;
  isEmpty: boolean;
}

export interface VmDetail {
  vmid: number;
  name: string;
  node: string;
  type: 'qemu' | 'lxc';
  status: string;
  cpu: { usage: number; total: number };
  memory: { usedMB: number; totalMB: number };
  uptime: number;
  config: {
    cores: number;
    sockets: number;
    memory: number;
    cpu: string;
    bios: string;
    machine: string;
    vga: string;
    scsihw: string;
    ostype: string;
    onboot: boolean;
    protection: boolean;
    boot: string;
    bootdisk: string;
    net: VmNet[];
    disks: VmDisk[];
    cdroms: VmCdrom[];
  };
}

export type VmConfigPatch = {
  cores?: number;
  sockets?: number;
  memory?: number;
  cpu?: string;
  bios?: 'seabios' | 'ovmf';
  machine?: string;
  vga?: string;
  scsihw?: string;
  ostype?: string;
  onboot?: number;
  protection?: number;
  boot?: string;
  bootdisk?: string;
  net0?: string;
  net1?: string;
  net2?: string;
  net3?: string;
  scsi0?: string;
  scsi1?: string;
  scsi2?: string;
  virtio0?: string;
  virtio1?: string;
  ide0?: string;
  ide1?: string;
  ide2?: string;
  sata0?: string;
  sata1?: string;
  delete?: string;
};

export function useVmDetail(clusterId: string, vmid: number | null) {
  return useQuery({
    queryKey: clusterKeys.vmDetail(clusterId, vmid ?? -1),
    queryFn: () => apiClient.get<VmDetail>(`/clusters/${clusterId}/vms/${vmid}`),
    enabled: !!clusterId && vmid != null,
  });
}

export function useUpdateVmConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clusterId,
      vmid,
      config,
    }: {
      clusterId: string;
      vmid: number;
      config: VmConfigPatch;
    }) => apiClient.put(`/clusters/${clusterId}/vms/${vmid}/config`, config),
    onSuccess: (_data, { clusterId, vmid }) => {
      qc.invalidateQueries({ queryKey: ['clusters', clusterId, 'vms', vmid] });
    },
  });
}

export function useResizeDisk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clusterId,
      vmid,
      disk,
      size,
    }: {
      clusterId: string;
      vmid: number;
      disk: string;
      size: string;
    }) => apiClient.post(`/clusters/${clusterId}/vms/${vmid}/resize`, { disk, size }),
    onSuccess: (_d, { clusterId, vmid }) => {
      qc.invalidateQueries({ queryKey: ['clusters', clusterId, 'vms', vmid] });
    },
  });
}

export function useVmConsole() {
  return useMutation({
    mutationFn: ({ clusterId, vmid }: { clusterId: string; vmid: number }) =>
      apiClient.post<{ ticket: string; port: number; host: string; node: string; vmid: number; vmType: string }>(
        `/clusters/${clusterId}/vms/${vmid}/console`,
      ),
  });
}

// ─── VM RRD metrics ────────────────────────────────────────────────────────

export interface VmRrdPoint {
  time: number;
  cpu?: number;
  mem?: number;
  maxmem?: number;
  netin?: number;
  netout?: number;
  diskread?: number;
  diskwrite?: number;
  disk?: number;
  maxdisk?: number;
}

export function useVmRrdData(
  clusterId: string,
  vmid: number | null,
  timeframe: 'hour' | 'day' | 'week' = 'hour',
) {
  return useQuery({
    queryKey: ['clusters', clusterId, 'vms', vmid, 'rrddata', timeframe],
    queryFn: () =>
      apiClient.get<VmRrdPoint[]>(`/clusters/${clusterId}/vms/${vmid}/rrddata`, { timeframe, cf: 'AVERAGE' }),
    enabled: !!clusterId && vmid != null,
    refetchInterval: 30_000,
  });
}

// ─── Storage ──────────────────────────────────────────────────────────────

export interface ClusterStorage {
  id: string;
  type: string;
  content: string[];
  shared: boolean;
  enabled: boolean;
  nodes: string[] | null;
  path: string | null;
  usage: { totalGB: number; usedGB: number; availGB: number } | null;
}

export interface StorageContentItem {
  volid: string;
  name: string;
  content: string;
  format: string;
  sizeGB: number | null;
  ctime: string | null;
  vmid: number | null;
  notes: string | null;
}

export function useClusterStorages(clusterId: string) {
  return useQuery({
    queryKey: storageKeys.list(clusterId),
    queryFn: () => apiClient.get<ClusterStorage[]>(`/clusters/${clusterId}/storage`),
    enabled: !!clusterId,
    staleTime: 30_000,
  });
}

export function useStorageContent(clusterId: string, node: string, storageId: string) {
  return useQuery({
    queryKey: storageKeys.content(clusterId, node, storageId),
    queryFn: () =>
      apiClient.get<StorageContentItem[]>(
        `/clusters/${clusterId}/nodes/${node}/storage/${storageId}/content`,
      ),
    enabled: !!clusterId && !!node && !!storageId,
    staleTime: 15_000,
  });
}

export function useDeleteStorage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clusterId, storageId }: { clusterId: string; storageId: string }) =>
      apiClient.delete<void>(`/clusters/${clusterId}/storage/${storageId}`),
    onSuccess: (_data, { clusterId }) => {
      qc.invalidateQueries({ queryKey: storageKeys.list(clusterId) });
    },
  });
}

export function useDeleteStorageContent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clusterId,
      node,
      storageId,
      volid,
    }: {
      clusterId: string;
      node: string;
      storageId: string;
      volid: string;
    }) => {
      const params = new URLSearchParams({ volid });
      return apiClient.delete<void>(
        `/clusters/${clusterId}/nodes/${node}/storage/${storageId}/content?${params.toString()}`,
      );
    },
    onSuccess: (_data, { clusterId, node, storageId }) => {
      qc.invalidateQueries({ queryKey: storageKeys.content(clusterId, node, storageId) });
    },
  });
}

export function useUploadFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      clusterId,
      node,
      storageId,
      file,
      contentType,
    }: {
      clusterId: string;
      node: string;
      storageId: string;
      file: File;
      contentType: string;
    }) => {
      const formData = new FormData();
      formData.append('file', file, file.name);
      formData.append('content', contentType);

      const token = localStorage.getItem('auth_token');
      const baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';
      const res = await fetch(
        `${baseUrl}/v1/clusters/${clusterId}/nodes/${node}/storage/${storageId}/upload`,
        {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: formData,
        },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: { message: 'Upload failed' } }));
        throw new Error((err as { error?: { message?: string } }).error?.message ?? 'Upload failed');
      }
      return res.json() as Promise<{ data: { upid: string } }>;
    },
    onSuccess: (_data, { clusterId, node, storageId }) => {
      setTimeout(() => {
        qc.invalidateQueries({ queryKey: storageKeys.content(clusterId, node, storageId) });
      }, 3_000);
    },
  });
}

export function useDownloadFromUrl() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clusterId,
      node,
      storageId,
      url,
      filename,
      content,
    }: {
      clusterId: string;
      node: string;
      storageId: string;
      url: string;
      filename: string;
      content: string;
    }) =>
      apiClient.post<{ upid: string }>(
        `/clusters/${clusterId}/nodes/${node}/storage/${storageId}/download-url`,
        { url, filename, content },
      ),
    onSuccess: (_data, { clusterId, node, storageId }) => {
      setTimeout(() => {
        qc.invalidateQueries({ queryKey: storageKeys.content(clusterId, node, storageId) });
      }, 3_000);
    },
  });
}

// ─── Templates ────────────────────────────────────────────────────────────

export interface ClusterTemplate {
  vmid: number;
  name: string;
  node: string;
}

export interface CloneVmRequest {
  newid: number;
  name: string;
  full: boolean;
  storage?: string;
  target?: string;
}

export function useClusterTemplates(clusterId: string) {
  return useQuery({
    queryKey: ['clusters', clusterId, 'templates'],
    queryFn: () => apiClient.get<ClusterTemplate[]>(`/clusters/${clusterId}/templates`),
    enabled: !!clusterId,
    staleTime: 30_000,
  });
}

export function useCloneVm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clusterId,
      node,
      templateVmid,
      data,
    }: {
      clusterId: string;
      node: string;
      templateVmid: number;
      data: CloneVmRequest;
    }) =>
      apiClient.post<{ upid: string; vmid: number; taskId: string }>(
        `/clusters/${clusterId}/nodes/${node}/qemu/${templateVmid}/clone`,
        data,
      ),
    onSuccess: (_result, { clusterId }) => {
      qc.invalidateQueries({ queryKey: clusterKeys.resources(clusterId) });
    },
  });
}

// ─── VM Creation ──────────────────────────────────────────────────────────

export interface CreateVmRequest {
  vmid: number;
  name: string;
  memory: number;
  cores: number;
  sockets: number;
  ostype: string;
  storage: string;
  diskSizeGB: number;
  diskBus: string;
  net0Bridge: string;
  netModel: string;
  iso?: string;
  start: boolean;
}

export function useNextVmId(clusterId: string) {
  return useQuery({
    queryKey: ['clusters', clusterId, 'nextid'],
    queryFn: () => apiClient.get<{ vmid: number }>(`/clusters/${clusterId}/nextid`),
    enabled: !!clusterId,
    staleTime: 0,
  });
}

export function useCreateVm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clusterId,
      node,
      data,
    }: {
      clusterId: string;
      node: string;
      data: CreateVmRequest;
    }) =>
      apiClient.post<{ upid: string; vmid: number; taskId: string }>(
        `/clusters/${clusterId}/nodes/${node}/vms`,
        data,
      ),
    onSuccess: (_result, { clusterId }) => {
      qc.invalidateQueries({ queryKey: clusterKeys.resources(clusterId) });
    },
  });
}

// ─── PVE Networks ─────────────────────────────────────────────────────────

export interface NodeNetworkIface {
  name: string;
  type: string;
  active: boolean;
  autostart: boolean;
  address: string | null;
  gateway: string | null;
  address6: string | null;
  bridgePorts: string | null;
  bondSlaves: string | null;
  comments: string | null;
}

export interface NodeNetworks {
  node: string;
  interfaces: NodeNetworkIface[];
}

export function useClusterNetworks(clusterId: string) {
  return useQuery({
    queryKey: pveNetworkKeys.list(clusterId),
    queryFn: () => apiClient.get<NodeNetworks[]>(`/clusters/${clusterId}/pve-networks`),
    enabled: !!clusterId,
    staleTime: 60_000,
  });
}
