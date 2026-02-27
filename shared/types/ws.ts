import type { ServiceState } from './models.js';

// ─── Client → Server ─────────────────────────────────────────────────────────

export interface WSSubscribeMessage {
  action: 'subscribe';
  topic: string;
}

export interface WSUnsubscribeMessage {
  action: 'unsubscribe';
  topic: string;
}

export type WSClientMessage = WSSubscribeMessage | WSUnsubscribeMessage;

// ─── Server → Client ─────────────────────────────────────────────────────────

export interface WSServerMessage<T = unknown> {
  topic: string;
  event: WSEventType;
  payload: T;
  timestamp: number;
}

export type WSEventType =
  | 'resource.updated'
  | 'resource.deleted'
  | 'state.changed'
  | 'metrics'
  | 'progress'
  | 'status.changed'
  | 'alert.triggered'
  | 'alert.resolved'
  | 'error';

// ─── Topic Patterns ───────────────────────────────────────────────────────────

/**
 * `clusters.{clusterId}.resources` — all VMs/containers/nodes in a cluster
 * `services.{serviceId}.state`     — state machine transitions
 * `services.{serviceId}.metrics`   — live CPU/memory/disk/network
 * `services.{serviceId}.provision` — provisioning step progress
 * `networks.{networkId}.status`    — network state changes
 * `alerts`                         — cluster-wide alert events
 */
export type WSTopicPattern =
  | `clusters.${string}.resources`
  | `services.${string}.state`
  | `services.${string}.metrics`
  | `services.${string}.provision`
  | `networks.${string}.status`
  | 'alerts';

// ─── Typed Payloads ───────────────────────────────────────────────────────────

export interface ResourceUpdatedPayload {
  type: 'vm' | 'container' | 'node' | 'storage';
  id: string | number;
  status: string;
  resources?: {
    cpu: number;
    memoryMB: number;
  };
}

export interface StateChangedPayload {
  serviceId: string;
  from: ServiceState;
  to: ServiceState;
  event: string;
}

export interface MetricsPayload {
  serviceId: string;
  timestamp: number;
  cpu: number;
  memoryMB: number;
  diskMB: number;
  networkRxBps: number;
  networkTxBps: number;
  [key: string]: number | string; // plugin-specific metrics
}

export interface ProvisionProgressPayload {
  serviceId: string;
  operationId: string;
  step: number;
  total: number;
  description: string;
  status: 'in_progress' | 'completed' | 'failed';
}

export interface AlertPayload {
  id: string;
  ruleId: string;
  ruleName: string;
  serviceId: string;
  serviceName: string;
  metric: string;
  value: number;
  threshold: number;
  severity: 'warning' | 'critical';
  triggeredAt: string;
  resolvedAt?: string;
}
