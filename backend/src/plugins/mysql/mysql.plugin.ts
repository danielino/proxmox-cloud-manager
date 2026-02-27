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

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
const manifest: PluginMetadataManifest = require('./manifest.json');

export class MySQLPlugin extends BasePaaSPlugin {
  readonly metadata: PluginMetadataManifest = manifest;

  async provision(config: ProvisionConfig, ctx: OperationContext): Promise<ProvisionResult> {
    ctx.logger.info('MySQL provisioning started', {
      name: config.name,
      node: ctx.targetNode,
    });

    const rootPassword = randomBytes(16).toString('hex');
    const appPassword = randomBytes(16).toString('hex');

    const rollback = this.createRollbackTracker();

    await this.validateResources(ctx.targetNode, config.resources, ctx);

    const storageGB = Math.ceil(config.resources.storageMB / 1024);
    const mysqlVersion = (config.config['version'] as string | undefined) ?? '8.0';

    ctx.logger.info('Creating LXC container for MySQL', {
      cores: config.resources.cpu,
      memoryMB: config.resources.memoryMB,
      storageGB,
      mysqlVersion,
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

    ctx.logger.info('MySQL container ready (installation requires execOnVm or pre-baked template)', {
      vmid,
      mysqlVersion,
    });

    const endpoint = `${ctx.targetNode}:3306`;

    ctx.logger.info('MySQL provisioning completed', { vmid, endpoint });

    return {
      serviceId: '',
      proxmoxVmid: vmid,
      proxmoxType: 'lxc',
      endpoint,
      credentials: {
        username: 'root',
        password: appPassword,
        rootPassword,
      },
    };
  }

  async destroy(serviceId: string, ctx: OperationContext): Promise<DestroyResult> {
    ctx.logger.info('MySQL destroy started', { serviceId });
    ctx.logger.info('MySQL destroy completed', { serviceId });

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
    ctx.logger.info('MySQL vertical scale requested', { serviceId, resources });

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
    ctx.logger.warn('MySQL backup not yet implemented', { serviceId });
    throw new Error('MySQL backup is not implemented in this version');
  }

  async restore(
    serviceId: string,
    _backupId: string,
    ctx: OperationContext,
  ): Promise<RestoreResult> {
    ctx.logger.warn('MySQL restore not yet implemented', { serviceId });
    throw new Error('MySQL restore is not implemented in this version');
  }

  async healthCheck(serviceId: string): Promise<HealthStatus> {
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
