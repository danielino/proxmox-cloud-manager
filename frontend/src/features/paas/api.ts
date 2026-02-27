import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { serviceKeys, catalogKeys } from '@/lib/query-keys';
import type { PaaSService, PaaSServiceDetail, PluginMetadata, ResourceSpec } from '@cloud-manager/shared';

// ─── Catalog ──────────────────────────────────────────────────────────────────

export function useCatalog() {
  return useQuery({
    queryKey: catalogKeys.all,
    queryFn: () => apiClient.get<PluginMetadata[]>('/v1/catalog'),
    staleTime: 60_000,
  });
}

// ─── Services ─────────────────────────────────────────────────────────────────

export function useServices(clusterId: string) {
  return useQuery({
    queryKey: serviceKeys.byCluster(clusterId),
    queryFn: () => apiClient.get<PaaSService[]>(`/v1/clusters/${clusterId}/services`),
    enabled: !!clusterId,
    refetchInterval: 15_000,
  });
}

export function useService(clusterId: string, serviceId: string) {
  return useQuery({
    queryKey: serviceKeys.detail(serviceId),
    queryFn: () =>
      apiClient.get<PaaSServiceDetail>(`/v1/clusters/${clusterId}/services/${serviceId}`),
    enabled: !!clusterId && !!serviceId,
    refetchInterval: 10_000,
  });
}

// ─── Provision ────────────────────────────────────────────────────────────────

export interface ProvisionServiceRequest {
  name: string;
  pluginType: string;
  config: Record<string, unknown>;
  nodeName: string;
  resources: ResourceSpec;
}

export function useProvisionService(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: ProvisionServiceRequest) =>
      apiClient.post<{ id: string; name: string; state: string; operationId: string }>(
        `/v1/clusters/${clusterId}/services`,
        data,
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: serviceKeys.byCluster(clusterId) });
    },
  });
}

// ─── Scale ────────────────────────────────────────────────────────────────────

export type ScaleRequest =
  | { type: 'vertical'; resources: ResourceSpec }
  | { type: 'horizontal'; replicas: number };

export function useScaleService(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ serviceId, data }: { serviceId: string; data: ScaleRequest }) =>
      apiClient.post<{ operationId: string }>(
        `/v1/clusters/${clusterId}/services/${serviceId}/scale`,
        data,
      ),
    onSuccess: (_d, { serviceId }) => {
      void qc.invalidateQueries({ queryKey: serviceKeys.detail(serviceId) });
      void qc.invalidateQueries({ queryKey: serviceKeys.byCluster(clusterId) });
    },
  });
}

// ─── Service Actions ──────────────────────────────────────────────────────────

export function useServiceAction(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      serviceId,
      action,
    }: {
      serviceId: string;
      action: 'start' | 'stop' | 'destroy';
    }) =>
      apiClient.post<{ operationId: string }>(
        `/v1/clusters/${clusterId}/services/${serviceId}/action`,
        { action },
      ),
    onSuccess: (_d, { serviceId }) => {
      setTimeout(() => {
        void qc.invalidateQueries({ queryKey: serviceKeys.detail(serviceId) });
        void qc.invalidateQueries({ queryKey: serviceKeys.byCluster(clusterId) });
      }, 1_500);
    },
  });
}
