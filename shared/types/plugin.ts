import type { ResourceSpec, ServiceState, PluginCategory } from './models.js';

// ─── Plugin Interface ─────────────────────────────────────────────────────────

export interface PluginMetadataManifest {
  name: string;
  displayName: string;
  version: string;
  category: PluginCategory;
  supportsHorizontalScaling: boolean;
  engineCompatibility: string; // SemVer range e.g. ">=1.0.0 <3.0.0"
  configSchema: Record<string, unknown>; // JSON Schema
  minimumResources: ResourceSpec;
}

export interface OperationContext {
  operationId: string;
  proxmox: ProxmoxContext;
  logger: Logger;
  targetNode: string;
  networkIp?: string;
  networkGateway?: string;
  networkCidr?: string;
}

export interface ProxmoxContext {
  getAvailableResources(node: string): Promise<ResourceSpec>;
  createLxc(node: string, config: LxcConfig): Promise<{ vmid: number }>;
  createVm(node: string, config: VmConfig): Promise<{ vmid: number }>;
  destroyVm(node: string, vmid: number): Promise<void>;
  startVm(node: string, vmid: number): Promise<void>;
  stopVm(node: string, vmid: number): Promise<void>;
  execOnVm(node: string, vmid: number, command: string): Promise<string>;
  waitForTask(node: string, upid: string): Promise<TaskResult>;
}

export interface LxcConfig {
  ostemplate: string;
  hostname: string;
  cores: number;
  memory: number; // MB
  rootfs: string; // storage:size
  net0?: string;
  password?: string;
  unprivileged?: boolean;
  features?: string;
}

export interface VmConfig {
  name: string;
  cores: number;
  memory: number; // MB
  scsi0?: string;
  net0?: string;
  iso?: string;
}

export interface TaskResult {
  status: 'stopped';
  exitstatus: string; // 'OK' or error message
}

export interface Logger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

// ─── Operation Results ────────────────────────────────────────────────────────

export interface ProvisionConfig {
  name: string;
  resources: ResourceSpec;
  config: Record<string, unknown>;
}

export interface ProvisionResult {
  serviceId: string;
  proxmoxVmid: number;
  proxmoxType: 'qemu' | 'lxc';
  endpoint: string;
  credentials: Record<string, string>;
}

export interface ScaleResult {
  serviceId: string;
  newResources?: ResourceSpec;
  newReplicaCount?: number;
}

export interface ReplicaConfig {
  targetCount: number;
  replicaResources?: ResourceSpec;
}

export interface BackupOptions {
  storage?: string;
  compress?: boolean;
}

export interface BackupResult {
  backupId: string;
  proxmoxBackupId: string;
  sizeBytes?: number;
}

export interface RestoreResult {
  serviceId: string;
}

export interface HealthStatus {
  healthy: boolean;
  state: ServiceState;
  details?: Record<string, unknown>;
}

export interface DestroyResult {
  serviceId: string;
  cleanedUpResources: string[];
}

// ─── Rollback ─────────────────────────────────────────────────────────────────

export interface RollbackStep {
  description: string;
  status: 'rolled_back' | 'rollback_failed';
  error?: unknown;
}

export interface RollbackReport {
  steps: RollbackStep[];
  allSucceeded: boolean;
}

// ─── Plugin Lifecycle ─────────────────────────────────────────────────────────

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export interface SystemContext {
  coreVersion: string;
  proxmox: ProxmoxContext;
  logger: Logger;
}

// ─── Plugin Interface (to be implemented by each plugin) ─────────────────────

export interface IPaaSPlugin {
  readonly metadata: PluginMetadataManifest;

  // Lifecycle
  validate(context: SystemContext): Promise<ValidationResult>;
  initialize(context: SystemContext): Promise<void>;
  shutdown(): Promise<void>;

  // Operations
  provision(config: ProvisionConfig, context: OperationContext): Promise<ProvisionResult>;
  scaleVertical(serviceId: string, resources: ResourceSpec, context: OperationContext): Promise<ScaleResult>;
  scaleHorizontal?(serviceId: string, config: ReplicaConfig, context: OperationContext): Promise<ScaleResult>;
  backup(serviceId: string, options: BackupOptions, context: OperationContext): Promise<BackupResult>;
  restore(serviceId: string, backupId: string, context: OperationContext): Promise<RestoreResult>;
  healthCheck(serviceId: string): Promise<HealthStatus>;
  destroy(serviceId: string, context: OperationContext): Promise<DestroyResult>;
}
