import { randomUUID } from 'node:crypto';
import type { ResourceSpec, OperationType } from '@cloud-manager/shared';
import type { ProxmoxContext, OperationContext, LxcConfig, VmConfig } from '@cloud-manager/shared';
import { pluginRegistry } from './plugin-registry.js';
import { ServiceStateMachine } from './state-machine.js';
import { topicManager } from '../../ws/topic-manager.js';
import { clusterManager } from '../proxmox/cluster-manager.js';
import { waitForTask } from '../proxmox/task-poller.js';
import { logAction } from '../audit/audit-service.js';
import { NotFoundError, InvalidTransitionError } from '../errors.js';
import {
  createService,
  getService,
  updateServiceState,
  updateServiceResources,
} from '../../db/queries/services.js';
import {
  createOperation,
  addCompletedStep,
  registerCompensation,
  completeOperation,
  failOperation,
  markRolledBack,
} from '../../db/queries/operations.js';

// ─── ProxmoxContext adapter ────────────────────────────────────────────────────

export function buildProxmoxContext(clusterId: string): ProxmoxContext {
  return {
    async getAvailableResources(node: string): Promise<ResourceSpec> {
      const client = clusterManager.getClient(clusterId);
      const status = await client.get<{
        cpu: number;
        maxcpu: number;
        mem: number;
        maxmem: number;
        rootfs?: { avail: number; total: number };
      }>(`/nodes/${node}/status`);

      const availableCpu = Math.max(0, status.maxcpu - Math.floor(status.cpu * status.maxcpu));
      const availableMemMB = Math.max(0, Math.floor((status.maxmem - status.mem) / (1024 * 1024)));
      const availableStorageMB = status.rootfs
        ? Math.max(0, Math.floor(status.rootfs.avail / (1024 * 1024)))
        : 10240;

      return {
        cpu: availableCpu,
        memoryMB: availableMemMB,
        storageMB: availableStorageMB,
      };
    },

    async createLxc(node: string, config: LxcConfig): Promise<{ vmid: number }> {
      const client = clusterManager.getClient(clusterId);

      // Get next available VMID
      const vmidResult = await client.get<number>('/cluster/nextid');
      const vmid = vmidResult;

      const payload: Record<string, unknown> = {
        vmid,
        ostemplate: config.ostemplate,
        hostname: config.hostname,
        cores: config.cores,
        memory: config.memory,
        rootfs: config.rootfs,
        unprivileged: config.unprivileged ?? 1,
        start: 0,
      };

      if (config.password) payload['password'] = config.password;
      if (config.net0) payload['net0'] = config.net0;
      if (config.features) payload['features'] = config.features;

      const upid = await client.post<string>(`/nodes/${node}/lxc`, payload);
      await waitForTask(client, node, upid);

      return { vmid };
    },

    async createVm(node: string, config: VmConfig): Promise<{ vmid: number }> {
      const client = clusterManager.getClient(clusterId);

      const vmidResult = await client.get<number>('/cluster/nextid');
      const vmid = vmidResult;

      const payload: Record<string, unknown> = {
        vmid,
        name: config.name,
        cores: config.cores,
        memory: config.memory,
        scsihw: 'virtio-scsi-pci',
      };

      if (config.scsi0) payload['scsi0'] = config.scsi0;
      if (config.net0) payload['net0'] = config.net0;
      if (config.iso) payload['ide2'] = `${config.iso},media=cdrom`;

      const upid = await client.post<string>(`/nodes/${node}/qemu`, payload);
      await waitForTask(client, node, upid);

      return { vmid };
    },

    async destroyVm(node: string, vmid: number): Promise<void> {
      const client = clusterManager.getClient(clusterId);

      // Try LXC first, then QEMU
      try {
        const upid = await client.delete<string>(`/nodes/${node}/lxc/${vmid}`);
        await waitForTask(client, node, upid);
      } catch {
        try {
          const upid = await client.delete<string>(`/nodes/${node}/qemu/${vmid}`);
          await waitForTask(client, node, upid);
        } catch (err) {
          // If VM doesn't exist, ignore
          const errObj = err as { httpStatus?: number };
          if (errObj.httpStatus !== 404) throw err;
        }
      }
    },

    async startVm(node: string, vmid: number): Promise<void> {
      const client = clusterManager.getClient(clusterId);

      // Try LXC first, then QEMU
      try {
        const upid = await client.post<string>(`/nodes/${node}/lxc/${vmid}/status/start`);
        await waitForTask(client, node, upid);
      } catch {
        const upid = await client.post<string>(`/nodes/${node}/qemu/${vmid}/status/start`);
        await waitForTask(client, node, upid);
      }
    },

    async stopVm(node: string, vmid: number): Promise<void> {
      const client = clusterManager.getClient(clusterId);

      try {
        const upid = await client.post<string>(`/nodes/${node}/lxc/${vmid}/status/stop`);
        await waitForTask(client, node, upid);
      } catch {
        const upid = await client.post<string>(`/nodes/${node}/qemu/${vmid}/status/stop`);
        await waitForTask(client, node, upid);
      }
    },

    async execOnVm(_node: string, _vmid: number, _command: string): Promise<string> {
      throw new Error('execOnVm is not implemented in this version');
    },

    async waitForTask(node: string, upid: string): Promise<{ status: 'stopped'; exitstatus: string }> {
      const client = clusterManager.getClient(clusterId);
      const result = await waitForTask(client, node, upid);
      return { status: 'stopped', exitstatus: result.exitstatus };
    },
  };
}

// ─── Emit helper ──────────────────────────────────────────────────────────────

function emitProvisionEvent(
  serviceId: string,
  step: string,
  status: 'started' | 'completed' | 'failed',
  details?: Record<string, unknown>,
): void {
  topicManager.emit(`services.${serviceId}.provision`, {
    topic: `services.${serviceId}.provision`,
    event: 'progress',
    payload: { step, status, ...(details ?? {}) },
    timestamp: Date.now(),
  });
}

// ─── Orchestrator ─────────────────────────────────────────────────────────────

export class PaaSOrchestrator {
  async provision(params: {
    clusterId: string;
    name: string;
    pluginType: string;
    config: Record<string, unknown>;
    targetNode: string;
    resources: ResourceSpec;
    requestUserId: string;
    requestUsername: string;
    requestIp?: string;
  }): Promise<{ serviceId: string; operationId: string }> {
    // 1. Verify plugin exists
    const plugin = pluginRegistry.get(params.pluginType);
    const manifest = pluginRegistry.getManifest(params.pluginType);

    // 2. Create service record in DB
    const service = await createService({
      name: params.name,
      clusterId: params.clusterId,
      pluginType: params.pluginType,
      pluginVersion: manifest.version,
      nodeName: params.targetNode,
      resources: params.resources,
      config: params.config,
    });

    const serviceId = service.id;

    // 3. Create operation record
    const operationId = randomUUID();
    await createOperation({
      id: operationId,
      serviceId,
      operationType: 'provision' as OperationType,
    });

    // 4. Update service with operationId
    await updateServiceState(serviceId, 'provisioning', { operationId });

    // 5. Run provisioning asynchronously
    Promise.resolve().then(async () => {
      const proxmox = buildProxmoxContext(params.clusterId);

      const operationContext: OperationContext = {
        operationId,
        proxmox,
        logger: {
          info: (msg, meta) => console.info(`[paas:${serviceId}] ${msg}`, meta ?? {}),
          warn: (msg, meta) => console.warn(`[paas:${serviceId}] ${msg}`, meta ?? {}),
          error: (msg, meta) => console.error(`[paas:${serviceId}] ${msg}`, meta ?? {}),
        },
        targetNode: params.targetNode,
      };

      emitProvisionEvent(serviceId, 'provision.start', 'started');

      try {
        await addCompletedStep(operationId, 'validate_resources');

        const provisionConfig = {
          name: params.name,
          resources: params.resources,
          config: params.config,
        };

        emitProvisionEvent(serviceId, 'provision.create_vm', 'started');
        const result = await plugin.provision(provisionConfig, operationContext);
        await addCompletedStep(operationId, 'create_vm');

        emitProvisionEvent(serviceId, 'provision.configure', 'started');
        await addCompletedStep(operationId, 'configure');

        // Update service to running state with result info
        await updateServiceState(serviceId, 'running', {
          endpoint: result.endpoint,
          credentials: result.credentials,
          proxmoxVmid: result.proxmoxVmid,
          operationId: null,
        });

        await completeOperation(operationId);

        emitProvisionEvent(serviceId, 'provision.complete', 'completed', {
          endpoint: result.endpoint,
        });

        await logAction({
          userId: params.requestUserId,
          username: params.requestUsername,
          action: 'paas.provision',
          resourceType: 'paas_service',
          resourceId: serviceId,
          resourceName: params.name,
          clusterId: params.clusterId,
          details: { pluginType: params.pluginType, operationId },
          ipAddress: params.requestIp,
        });
      } catch (err) {
        console.error(`[paas:${serviceId}] Provisioning failed:`, err);

        emitProvisionEvent(serviceId, 'provision.failed', 'failed', {
          error: err instanceof Error ? err.message : String(err),
        });

        await updateServiceState(serviceId, 'destroyed', {
          operationId: null,
          destroyedAt: new Date(),
        });

        await failOperation(operationId);

        await logAction({
          userId: params.requestUserId,
          username: params.requestUsername,
          action: 'paas.provision',
          resourceType: 'paas_service',
          resourceId: serviceId,
          resourceName: params.name,
          clusterId: params.clusterId,
          details: {
            pluginType: params.pluginType,
            operationId,
            error: err instanceof Error ? err.message : String(err),
            result: 'failure',
          },
          ipAddress: params.requestIp,
        });
      }
    }).catch((err: unknown) => {
      console.error(`[paas:${serviceId}] Unhandled async provision error:`, err);
    });

    return { serviceId, operationId };
  }

  async destroy(
    serviceId: string,
    params: {
      requestUserId: string;
      requestUsername: string;
      requestIp?: string;
    },
  ): Promise<{ operationId: string }> {
    const service = await getService(serviceId);

    // Validate state machine transition
    const sm = new ServiceStateMachine(serviceId, service.state);
    if (!sm.canTransition({ type: 'DESTROY' })) {
      throw new InvalidTransitionError(serviceId, service.state, 'DESTROY');
    }

    const operationId = randomUUID();
    await createOperation({
      id: operationId,
      serviceId,
      operationType: 'destroy' as OperationType,
    });

    // Soft destroy immediately
    await updateServiceState(serviceId, 'destroyed', {
      operationId: null,
      destroyedAt: new Date(),
    });

    // Run actual Proxmox cleanup asynchronously
    Promise.resolve().then(async () => {
      try {
        if (service.proxmoxVmid && service.clusterId) {
          const proxmox = buildProxmoxContext(service.clusterId);
          const plugin = pluginRegistry.get(service.pluginType);

          const operationContext: OperationContext = {
            operationId,
            proxmox,
            logger: {
              info: (msg, meta) => console.info(`[paas:${serviceId}] ${msg}`, meta ?? {}),
              warn: (msg, meta) => console.warn(`[paas:${serviceId}] ${msg}`, meta ?? {}),
              error: (msg, meta) => console.error(`[paas:${serviceId}] ${msg}`, meta ?? {}),
            },
            targetNode: service.nodeName,
          };

          await plugin.destroy(serviceId, operationContext);
          await addCompletedStep(operationId, 'destroy_vm');
        }

        await completeOperation(operationId);

        await logAction({
          userId: params.requestUserId,
          username: params.requestUsername,
          action: 'paas.destroy',
          resourceType: 'paas_service',
          resourceId: serviceId,
          resourceName: service.name,
          clusterId: service.clusterId,
          details: { operationId },
          ipAddress: params.requestIp,
        });
      } catch (err) {
        console.error(`[paas:${serviceId}] Destroy cleanup failed:`, err);
        await failOperation(operationId);

        await logAction({
          userId: params.requestUserId,
          username: params.requestUsername,
          action: 'paas.destroy',
          resourceType: 'paas_service',
          resourceId: serviceId,
          resourceName: service.name,
          clusterId: service.clusterId,
          details: {
            operationId,
            error: err instanceof Error ? err.message : String(err),
            result: 'failure',
          },
          ipAddress: params.requestIp,
        });
      }
    }).catch((err: unknown) => {
      console.error(`[paas:${serviceId}] Unhandled async destroy error:`, err);
    });

    return { operationId };
  }

  async scaleVertical(
    serviceId: string,
    resources: ResourceSpec,
    params: {
      requestUserId: string;
      requestUsername: string;
      requestIp?: string;
    },
  ): Promise<{ operationId: string }> {
    const service = await getService(serviceId);

    const sm = new ServiceStateMachine(serviceId, service.state);
    if (!sm.canTransition({ type: 'SCALE_START', scaleType: 'vertical' })) {
      throw new InvalidTransitionError(serviceId, service.state, 'SCALE_START');
    }

    const operationId = randomUUID();
    await createOperation({
      id: operationId,
      serviceId,
      operationType: 'scale' as OperationType,
    });

    await updateServiceState(serviceId, 'scaling', { operationId });

    Promise.resolve().then(async () => {
      try {
        const proxmox = buildProxmoxContext(service.clusterId);
        const plugin = pluginRegistry.get(service.pluginType);

        const operationContext: OperationContext = {
          operationId,
          proxmox,
          logger: {
            info: (msg, meta) => console.info(`[paas:${serviceId}] ${msg}`, meta ?? {}),
            warn: (msg, meta) => console.warn(`[paas:${serviceId}] ${msg}`, meta ?? {}),
            error: (msg, meta) => console.error(`[paas:${serviceId}] ${msg}`, meta ?? {}),
          },
          targetNode: service.nodeName,
        };

        const result = await plugin.scaleVertical(serviceId, resources, operationContext);
        await addCompletedStep(operationId, 'scale_vertical');

        if (result.newResources) {
          await updateServiceResources(serviceId, result.newResources);
        }

        await updateServiceState(serviceId, 'running', { operationId: null });
        await completeOperation(operationId);

        await logAction({
          userId: params.requestUserId,
          username: params.requestUsername,
          action: 'paas.scale',
          resourceType: 'paas_service',
          resourceId: serviceId,
          resourceName: service.name,
          clusterId: service.clusterId,
          details: { operationId, scaleType: 'vertical', resources },
          ipAddress: params.requestIp,
        });
      } catch (err) {
        console.error(`[paas:${serviceId}] Scale vertical failed:`, err);
        await updateServiceState(serviceId, 'error', { operationId: null });
        await failOperation(operationId);

        await logAction({
          userId: params.requestUserId,
          username: params.requestUsername,
          action: 'paas.scale',
          resourceType: 'paas_service',
          resourceId: serviceId,
          resourceName: service.name,
          clusterId: service.clusterId,
          details: {
            operationId,
            scaleType: 'vertical',
            error: err instanceof Error ? err.message : String(err),
            result: 'failure',
          },
          ipAddress: params.requestIp,
        });
      }
    }).catch((err: unknown) => {
      console.error(`[paas:${serviceId}] Unhandled async scale error:`, err);
    });

    return { operationId };
  }

  async scaleHorizontal(
    serviceId: string,
    replicaCount: number,
    params: {
      requestUserId: string;
      requestUsername: string;
      requestIp?: string;
    },
  ): Promise<{ operationId: string }> {
    const service = await getService(serviceId);

    const plugin = pluginRegistry.get(service.pluginType);
    const manifest = pluginRegistry.getManifest(service.pluginType);

    if (!manifest.supportsHorizontalScaling || !plugin.scaleHorizontal) {
      throw new InvalidTransitionError(
        serviceId,
        service.state,
        'SCALE_HORIZONTAL_NOT_SUPPORTED',
      );
    }

    const sm = new ServiceStateMachine(serviceId, service.state);
    if (!sm.canTransition({ type: 'SCALE_START', scaleType: 'horizontal' })) {
      throw new InvalidTransitionError(serviceId, service.state, 'SCALE_START');
    }

    const operationId = randomUUID();
    await createOperation({
      id: operationId,
      serviceId,
      operationType: 'scale' as OperationType,
    });

    await updateServiceState(serviceId, 'scaling', { operationId });

    Promise.resolve().then(async () => {
      try {
        const proxmox = buildProxmoxContext(service.clusterId);

        const operationContext: OperationContext = {
          operationId,
          proxmox,
          logger: {
            info: (msg, meta) => console.info(`[paas:${serviceId}] ${msg}`, meta ?? {}),
            warn: (msg, meta) => console.warn(`[paas:${serviceId}] ${msg}`, meta ?? {}),
            error: (msg, meta) => console.error(`[paas:${serviceId}] ${msg}`, meta ?? {}),
          },
          targetNode: service.nodeName,
        };

        await plugin.scaleHorizontal!(serviceId, { targetCount: replicaCount }, operationContext);
        await addCompletedStep(operationId, 'scale_horizontal');

        await updateServiceState(serviceId, 'running', { operationId: null });
        await completeOperation(operationId);

        await logAction({
          userId: params.requestUserId,
          username: params.requestUsername,
          action: 'paas.scale',
          resourceType: 'paas_service',
          resourceId: serviceId,
          resourceName: service.name,
          clusterId: service.clusterId,
          details: { operationId, scaleType: 'horizontal', replicaCount },
          ipAddress: params.requestIp,
        });
      } catch (err) {
        console.error(`[paas:${serviceId}] Scale horizontal failed:`, err);
        await updateServiceState(serviceId, 'error', { operationId: null });
        await failOperation(operationId);
      }
    }).catch((err: unknown) => {
      console.error(`[paas:${serviceId}] Unhandled async horizontal scale error:`, err);
    });

    return { operationId };
  }

  async start(serviceId: string): Promise<void> {
    const service = await getService(serviceId);

    const sm = new ServiceStateMachine(serviceId, service.state);
    if (!sm.canTransition({ type: 'START' })) {
      throw new InvalidTransitionError(serviceId, service.state, 'START');
    }

    if (service.proxmoxVmid) {
      const proxmox = buildProxmoxContext(service.clusterId);
      await proxmox.startVm(service.nodeName, service.proxmoxVmid);
    }

    await updateServiceState(serviceId, 'running');
  }

  async stop(serviceId: string): Promise<void> {
    const service = await getService(serviceId);

    const sm = new ServiceStateMachine(serviceId, service.state);
    if (!sm.canTransition({ type: 'STOP' })) {
      throw new InvalidTransitionError(serviceId, service.state, 'STOP');
    }

    if (service.proxmoxVmid) {
      const proxmox = buildProxmoxContext(service.clusterId);
      await proxmox.stopVm(service.nodeName, service.proxmoxVmid);
    }

    await updateServiceState(serviceId, 'stopped');
  }
}

export const paasOrchestrator = new PaaSOrchestrator();
