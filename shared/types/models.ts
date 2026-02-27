// ─── Service Lifecycle ────────────────────────────────────────────────────────

export type ServiceState =
  | 'provisioning'
  | 'running'
  | 'stopped'
  | 'scaling'
  | 'error'
  | 'maintenance'
  | 'degraded'
  | 'recovering'
  | 'migrating'
  | 'destroyed';

export type ServiceEvent =
  | { type: 'PROVISION_COMPLETE' }
  | { type: 'PROVISION_FAILED'; error: string }
  | { type: 'STOP' }
  | { type: 'START' }
  | { type: 'SCALE_START'; scaleType: 'vertical' | 'horizontal' }
  | { type: 'SCALE_COMPLETE' }
  | { type: 'SCALE_FAILED'; error: string }
  | { type: 'ERROR_DETECTED'; error: string }
  | { type: 'RECOVERY_START' }
  | { type: 'RECOVERY_COMPLETE' }
  | { type: 'RECOVERY_FAILED'; error: string }
  | { type: 'MAINTENANCE_START' }
  | { type: 'MAINTENANCE_COMPLETE' }
  | { type: 'HEALTH_DEGRADED' }
  | { type: 'HEALTH_RESTORED' }
  | { type: 'MIGRATE_START' }
  | { type: 'MIGRATE_COMPLETE' }
  | { type: 'MIGRATE_FAILED'; error: string }
  | { type: 'DESTROY' };

// ─── Cluster ──────────────────────────────────────────────────────────────────

export type ClusterStatus = 'connected' | 'disconnected' | 'error';

export interface ClusterEndpoint {
  host: string;
  port: number;
}

export interface Cluster {
  id: string;
  name: string;
  status: ClusterStatus;
  proxmoxVersion: string | null;
  nodeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClusterDetail extends Cluster {
  endpoints: ClusterEndpoint[];
  tlsVerify: boolean;
  apiTokenId: string;
  tlsFingerprint: string | null;
}

// ─── Node ─────────────────────────────────────────────────────────────────────

export type NodeStatus = 'online' | 'offline' | 'unknown';

export interface NodeResources {
  cpu: number; // cores
  cpuUsage: number; // 0-1 fraction
  memoryTotalMB: number;
  memoryUsedMB: number;
  storageTotalGB: number;
  storageUsedGB: number;
}

export interface Node {
  name: string;
  status: NodeStatus;
  uptime: number; // seconds
  resources: NodeResources;
}

// ─── PaaS Service ─────────────────────────────────────────────────────────────

export type PluginCategory = 'database' | 'runtime' | 'orchestration' | 'messaging';

export interface ResourceSpec {
  cpu: number;
  memoryMB: number;
  storageMB: number;
}

export interface PaaSService {
  id: string;
  name: string;
  clusterId: string;
  pluginType: string;
  pluginVersion: string;
  state: ServiceState;
  networkId: string | null;
  networkName: string | null;
  nodeName: string;
  proxmoxVmid: number | null;
  proxmoxType: 'qemu' | 'lxc';
  endpoint: string | null;
  ipAddress: string | null;
  resources: ResourceSpec;
  allowedActions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PaaSServiceDetail extends PaaSService {
  config: Record<string, unknown>;
  credentials: Record<string, string> | null;
  replicas: PaaSReplica[];
}

export interface PaaSReplica {
  id: string;
  serviceId: string;
  role: 'primary' | 'replica' | 'arbiter';
  nodeName: string;
  proxmoxVmid: number;
  ipAddress: string | null;
  state: 'provisioning' | 'running' | 'stopped' | 'error';
  createdAt: string;
}

// ─── Plugin / Catalog ─────────────────────────────────────────────────────────

export interface PluginMetadata {
  name: string;
  displayName: string;
  version: string;
  category: PluginCategory;
  supportsHorizontalScaling: boolean;
  status: 'ready' | 'unavailable';
  configSchema: Record<string, unknown>; // JSON Schema
  minimumResources: ResourceSpec;
  engineCompatibility: string; // SemVer range
}

// ─── Virtual Network ──────────────────────────────────────────────────────────

export type NetworkState = 'creating' | 'active' | 'deleting' | 'error';

export interface IpUsage {
  total: number;
  allocated: number;
  available: number;
}

export interface VirtualNetwork {
  id: string;
  name: string;
  clusterId: string;
  cidr: string;
  gateway: string;
  vni: number;
  dhcpEnabled: boolean;
  state: NetworkState;
  serviceCount: number;
  ipUsage: IpUsage;
  createdAt: string;
  updatedAt: string;
}

export interface IPAllocation {
  id: string;
  networkId: string;
  ipAddress: string;
  macAddress: string | null;
  resourceType: 'gateway' | 'paas_service' | 'replica' | 'reserved';
  resourceId: string | null;
  state: 'allocated' | 'released';
  allocatedAt: string;
  releasedAt: string | null;
}

// ─── Firewall ─────────────────────────────────────────────────────────────────

export type FirewallDirection = 'inbound' | 'outbound';
export type FirewallProtocol = 'tcp' | 'udp' | 'icmp' | 'any';
export type FirewallAction = 'allow' | 'deny';

export interface FirewallRule {
  id: string;
  networkId: string | null;
  serviceId: string | null;
  securityGroupId: string | null;
  direction: FirewallDirection;
  protocol: FirewallProtocol;
  portRange: string | null;
  source: string;
  destination: string;
  action: FirewallAction;
  priority: number;
  description: string | null;
  createdAt: string;
}

export interface SecurityGroup {
  id: string;
  name: string;
  clusterId: string;
  description: string | null;
  rules: FirewallRule[];
  createdAt: string;
  updatedAt: string;
}

// ─── Network Peering ──────────────────────────────────────────────────────────

export type PeeringMode = 'full' | 'selective';
export type PeeringState = 'creating' | 'active' | 'deleting' | 'error';

export interface AllowedProtocol {
  protocol: FirewallProtocol;
  portRange: string;
}

export interface NetworkPeering {
  id: string;
  networkAId: string;
  networkBId: string;
  mode: PeeringMode;
  allowedProtocols: AllowedProtocol[] | null;
  state: PeeringState;
  createdAt: string;
}

// ─── Inventory ────────────────────────────────────────────────────────────────

export interface InventoryFolder {
  id: string;
  clusterId: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryPlacement {
  id: string;
  clusterId: string;
  vmid: number;
  folderId: string | null;
  placedAt: string;
}

// ─── User & Auth ──────────────────────────────────────────────────────────────

export type UserRole = 'admin' | 'operator' | 'developer';
export type AuthProvider = 'local' | 'ldap';

export interface User {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  authProvider: AuthProvider;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// ─── Audit Log ────────────────────────────────────────────────────────────────

export interface AuditLogEntry {
  id: string;
  userId: string | null;
  username: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  resourceName: string | null;
  clusterId: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

// ─── Backup ───────────────────────────────────────────────────────────────────

export type BackupState = 'creating' | 'completed' | 'failed' | 'restoring' | 'deleted';

export interface Backup {
  id: string;
  serviceId: string;
  proxmoxBackupId: string;
  sizeBytes: number | null;
  state: BackupState;
  createdAt: string;
  completedAt: string | null;
}

// ─── Operation Log ────────────────────────────────────────────────────────────

export type OperationType = 'provision' | 'scale' | 'backup' | 'destroy' | 'migrate';
export type OperationState = 'in_progress' | 'completed' | 'failed' | 'rolled_back';

export interface OperationLog {
  id: string;
  serviceId: string;
  operationType: OperationType;
  state: OperationState;
  stepsCompleted: string[];
  startedAt: string;
  completedAt: string | null;
}
