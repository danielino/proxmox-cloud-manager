// Structured query key hierarchy for TanStack Query cache management

export const clusterKeys = {
  all: ['clusters'] as const,
  detail: (id: string) => ['clusters', id] as const,
  nodes: (clusterId: string) => ['clusters', clusterId, 'nodes'] as const,
  nodeMetrics: (clusterId: string, nodeName: string, timeframe: string) =>
    ['clusters', clusterId, 'nodes', nodeName, 'metrics', timeframe] as const,
  resources: (clusterId: string) => ['clusters', clusterId, 'resources'] as const,
  vmDetail: (clusterId: string, vmid: number) => ['clusters', clusterId, 'vms', vmid] as const,
};

export const serviceKeys = {
  all: ['services'] as const,
  byCluster: (clusterId: string) => ['services', 'cluster', clusterId] as const,
  detail: (id: string) => ['services', id] as const,
  metrics: (id: string, timeframe: string) => ['services', id, 'metrics', timeframe] as const,
};

export const catalogKeys = {
  all: ['catalog'] as const,
};

export const networkKeys = {
  all: ['networks'] as const,
  byCluster: (clusterId: string) => ['networks', 'cluster', clusterId] as const,
  detail: (id: string) => ['networks', id] as const,
};

export const firewallKeys = {
  rules: (networkId: string) => ['firewall', 'rules', networkId] as const,
  groups: (clusterId: string) => ['firewall', 'groups', clusterId] as const,
};

export const alertKeys = {
  rules: (clusterId: string) => ['alerts', 'rules', clusterId] as const,
};

export const auditKeys = {
  log: (filters: Record<string, unknown>) => ['audit', filters] as const,
};

export const storageKeys = {
  list: (clusterId: string) => ['clusters', clusterId, 'storage'] as const,
  content: (clusterId: string, node: string, storageId: string) =>
    ['clusters', clusterId, 'storage', storageId, 'content', node] as const,
};

export const pveNetworkKeys = {
  list: (clusterId: string) => ['clusters', clusterId, 'pve-networks'] as const,
};

export const inventoryKeys = {
  folders: (clusterId: string) => ['inventory', clusterId, 'folders'] as const,
  placements: (clusterId: string) => ['inventory', clusterId, 'placements'] as const,
};
