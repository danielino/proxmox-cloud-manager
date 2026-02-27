import type {
  Cluster,
  ClusterDetail,
  Node,
  PaaSService,
  PaaSServiceDetail,
  PluginMetadata,
  VirtualNetwork,
  IPAllocation,
  FirewallRule,
  SecurityGroup,
  NetworkPeering,
  User,
  AuditLogEntry,
  Backup,
  ResourceSpec,
  AllowedProtocol,
  PeeringMode,
  FirewallDirection,
  FirewallProtocol,
  FirewallAction,
  InventoryFolder,
  InventoryPlacement,
} from './models.js';

// ─── Shared ───────────────────────────────────────────────────────────────────

export interface ApiResponse<T> {
  data: T;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INSUFFICIENT_RESOURCES'
  | 'FORBIDDEN'
  | 'UNAUTHORIZED'
  | 'PROXMOX_ERROR'
  | 'PLUGIN_ERROR'
  | 'OPERATION_IN_PROGRESS'
  | 'INTERNAL_ERROR';

// ─── Task ─────────────────────────────────────────────────────────────────────

export interface TaskStatus {
  taskId: string;
  upid: string;
  status: 'running' | 'completed' | 'failed';
  progress: number; // 0-1
  log: string[];
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  user: User;
  expiresAt: string;
}

export interface RefreshResponse {
  token: string;
  expiresAt: string;
}

// ─── Clusters ─────────────────────────────────────────────────────────────────

export interface CreateClusterRequest {
  name: string;
  endpoints: Array<{ host: string; port: number }>;
  apiTokenId: string;
  apiTokenSecret: string;
  tlsVerify: boolean;
}

export type ClusterListResponse = ApiResponse<Cluster[]>;
export type ClusterDetailResponse = ApiResponse<ClusterDetail>;

// ─── Nodes ────────────────────────────────────────────────────────────────────

export type NodeListResponse = ApiResponse<Node[]>;

export interface NodeMetricsResponse {
  nodeName: string;
  timeframe: string;
  resolution: number;
  series: Record<string, MetricSeries>;
}

export interface MetricSeries {
  timestamps: number[];
  values: number[];
}

// ─── VM Actions ───────────────────────────────────────────────────────────────

export type VmActionType = 'start' | 'stop' | 'shutdown' | 'reboot' | 'migrate' | 'snapshot';

export interface VmActionRequest {
  action: VmActionType;
  params?: {
    targetNode?: string;
    snapshotName?: string;
  };
}

export interface VmActionResponse {
  taskId: string;
  upid: string;
  status: 'running';
}

// ─── PaaS Services ────────────────────────────────────────────────────────────

export interface CreateServiceRequest {
  name: string;
  pluginType: string;
  networkId?: string;
  config: Record<string, unknown>;
}

export interface CreateServiceResponse {
  id: string;
  name: string;
  state: 'provisioning';
  operationId: string;
}

export interface ScaleServiceRequest {
  type: 'vertical' | 'horizontal';
  resources?: ResourceSpec;
  replicas?: number;
}

export interface ServiceActionRequest {
  action: 'start' | 'stop' | 'destroy';
}

export type ServiceListResponse = ApiResponse<PaaSService[]>;
export type ServiceDetailResponse = ApiResponse<PaaSServiceDetail>;

// ─── Catalog ──────────────────────────────────────────────────────────────────

export type CatalogResponse = ApiResponse<PluginMetadata[]>;

// ─── Virtual Networks ─────────────────────────────────────────────────────────

export interface CreateNetworkRequest {
  name: string;
  cidr: string;
}

export interface NetworkDetailResponse {
  data: VirtualNetwork & {
    ipAllocations: IPAllocation[];
  };
}

export type NetworkListResponse = ApiResponse<VirtualNetwork[]>;

// ─── Peering ──────────────────────────────────────────────────────────────────

export interface CreatePeeringRequest {
  networkAId: string;
  networkBId: string;
  mode: PeeringMode;
  allowedProtocols?: AllowedProtocol[];
}

export type PeeringListResponse = ApiResponse<NetworkPeering[]>;

// ─── Firewall ─────────────────────────────────────────────────────────────────

export interface CreateFirewallRuleRequest {
  direction: FirewallDirection;
  protocol: FirewallProtocol;
  portRange?: string;
  source: string;
  destination?: string;
  action: FirewallAction;
  priority?: number;
  description?: string;
}

export interface CreateSecurityGroupRequest {
  name: string;
  description?: string;
  rules: CreateFirewallRuleRequest[];
}

export interface AttachSecurityGroupRequest {
  networkId?: string;
  serviceId?: string;
}

export type FirewallRuleListResponse = ApiResponse<FirewallRule[]>;
export type SecurityGroupListResponse = ApiResponse<SecurityGroup[]>;

// ─── Monitoring ───────────────────────────────────────────────────────────────

export interface ServiceMetricsResponse {
  serviceId: string;
  timeframe: string;
  resolution: number;
  series: Record<string, MetricSeries>;
}

export interface CreateAlertRuleRequest {
  name: string;
  serviceId: string;
  metric: string;
  operator: 'gt' | 'lt' | 'gte' | 'lte';
  threshold: number;
  durationSeconds: number;
  severity: 'warning' | 'critical';
}

export interface NetworkDiagnosticsResponse {
  sourceServiceId: string;
  targetServiceId: string;
  path: DiagnosticPathStep[];
  latencyMs: number | null;
  reachable: boolean;
  firewallBlocks: string[];
}

export interface DiagnosticPathStep {
  type: 'source' | 'network' | 'peering' | 'target';
  label: string;
}

// ─── Inventory ────────────────────────────────────────────────────────────────

export type InventoryFoldersResponse = ApiResponse<InventoryFolder[]>;
export type InventoryPlacementsResponse = ApiResponse<InventoryPlacement[]>;

// ─── Audit Log ────────────────────────────────────────────────────────────────

export interface AuditLogQuery {
  userId?: string;
  action?: string;
  resourceType?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export type AuditLogResponse = PaginatedResponse<AuditLogEntry>;
