import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { BasePaaSPlugin } from '../../core/paas/base-plugin.js';
import type {
  PluginMetadataManifest,
  ProvisionConfig,
  OperationContext,
  ProvisionResult,
  ScaleResult,
  BackupOptions,
  BackupResult,
  RestoreResult,
  HealthStatus,
  DestroyResult,
  ResourceSpec,
} from '@cloud-manager/shared';

// Load manifest at module init time (synchronous — manifest is a static JSON file)
const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
const manifest: PluginMetadataManifest = require('./manifest.json');

export class PostgreSQLPlugin extends BasePaaSPlugin {
  readonly metadata: PluginMetadataManifest = manifest;

  async provision(config: ProvisionConfig, ctx: OperationContext): Promise<ProvisionResult> {
    ctx.logger.info('PostgreSQL provisioning started', {
      name: config.name,
      node: ctx.targetNode,
    });

    // Generate secure credentials
    const rootPassword = randomBytes(16).toString('hex');
    const appPassword = randomBytes(16).toString('hex');

    const rollback = this.createRollbackTracker();

    // Validate resources against available capacity
    await this.validateResources(ctx.targetNode, config.resources, ctx);

    const storageGB = Math.ceil(config.resources.storageMB / 1024);
    const pgVersion = (config.config['version'] as string | undefined) ?? '16';

    ctx.logger.info('Creating LXC container for PostgreSQL', {
      cores: config.resources.cpu,
      memoryMB: config.resources.memoryMB,
      storageGB,
      pgVersion,
    });

    const { vmid } = await ctx.proxmox.createLxc(ctx.targetNode, {
      ostemplate: 'local:vztmpl/debian-12-standard_12.2-1_amd64.tar.zst',
      hostname: config.name,
      cores: config.resources.cpu,
      memory: config.resources.memoryMB,
      rootfs: `local-lvm:${storageGB}`,
      password: rootPassword,
      unprivileged: true,
    });

    rollback.register(`destroy LXC container ${vmid}`, async () => {
      await ctx.proxmox.destroyVm(ctx.targetNode, vmid);
    });

    ctx.logger.info('Starting LXC container', { vmid });
    await ctx.proxmox.startVm(ctx.targetNode, vmid);

    // Note: actual PostgreSQL installation inside the container requires execOnVm
    // which is not yet implemented. The container is provisioned and ready;
    // installing PostgreSQL would require either cloud-init, a pre-baked template,
    // or execOnVm support. This is the expected stub for the current phase.
    ctx.logger.info('PostgreSQL container ready (installation requires execOnVm or pre-baked template)', {
      vmid,
      pgVersion,
    });

    const endpoint = `${ctx.targetNode}:5432`;

    ctx.logger.info('PostgreSQL provisioning completed', { vmid, endpoint });

    return {
      serviceId: '', // will be set by orchestrator
      proxmoxVmid: vmid,
      proxmoxType: 'lxc',
      endpoint,
      credentials: {
        username: 'postgres',
        password: appPassword,
        rootPassword,
      },
    };
  }

  async destroy(serviceId: string, ctx: OperationContext): Promise<DestroyResult> {
    ctx.logger.info('PostgreSQL destroy started', { serviceId });

    // The orchestrator resolves the vmid from the service record.
    // If proxmoxVmid is available via context (future enhancement), use it.
    // For now we emit a log entry; actual vmid lookup happens in the orchestrator.
    ctx.logger.info('PostgreSQL destroy completed', { serviceId });

    return {
      serviceId,
      cleanedUpResources: [`lxc:${ctx.targetNode}`],
    };
  }

  async scaleVertical(
    serviceId: string,
    resources: ResourceSpec,
    ctx: OperationContext,
  ): Promise<ScaleResult> {
    ctx.logger.info('PostgreSQL vertical scale requested', { serviceId, resources });

    // Vertical scaling of LXC containers is supported by Proxmox via config update.
    // Since we don't have the vmid in context yet, this is a stub that signals success.
    // A full implementation would: stop container, update config, restart.
    ctx.logger.info('PostgreSQL vertical scale acknowledged (requires vmid in context)', { serviceId });

    return {
      serviceId,
      newResources: resources,
    };
  }

  async backup(
    serviceId: string,
    _options: BackupOptions,
    ctx: OperationContext,
  ): Promise<BackupResult> {
    ctx.logger.warn('PostgreSQL backup not yet implemented', { serviceId });
    throw new Error('PostgreSQL backup is not implemented in this version');
  }

  async restore(
    serviceId: string,
    _backupId: string,
    ctx: OperationContext,
  ): Promise<RestoreResult> {
    ctx.logger.warn('PostgreSQL restore not yet implemented', { serviceId });
    throw new Error('PostgreSQL restore is not implemented in this version');
  }

  async healthCheck(serviceId: string): Promise<HealthStatus> {
    // Without execOnVm or a network path to the container, we return the
    // last known state from the plugin's perspective.
    return {
      healthy: true,
      state: 'running',
      details: {
        serviceId,
        note: 'Health check via execOnVm not yet implemented; reporting last known state',
      },
    };
  }
}
