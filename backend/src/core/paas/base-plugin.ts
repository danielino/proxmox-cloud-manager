import type {
  IPaaSPlugin,
  PluginMetadataManifest,
  SystemContext,
  ValidationResult,
  ResourceSpec,
} from '@cloud-manager/shared';
import { RollbackTracker } from './rollback-tracker.js';
import { InsufficientResourcesError } from '../errors.js';

export abstract class BasePaaSPlugin implements Pick<IPaaSPlugin, 'validate' | 'initialize' | 'shutdown'> {
  abstract readonly metadata: PluginMetadataManifest;

  async validate(context: SystemContext): Promise<ValidationResult> {
    // Default: check engine version compatibility
    try {
      const { satisfies } = await import('semver');
      const compatible = satisfies(context.coreVersion, this.metadata.engineCompatibility);
      if (!compatible) {
        return {
          ok: false,
          errors: [
            `Plugin requires engine ${this.metadata.engineCompatibility}, got ${context.coreVersion}`,
          ],
        };
      }
    } catch {
      // semver not available or invalid range — skip engine check
    }
    return { ok: true, errors: [] };
  }

  async initialize(_context: SystemContext): Promise<void> {
    // Default: no-op. Override for setup (connection pool, etc.)
  }

  async shutdown(): Promise<void> {
    // Default: no-op. Override for cleanup.
  }

  protected async validateResources(
    node: string,
    required: ResourceSpec,
    context: { proxmox: { getAvailableResources(node: string): Promise<ResourceSpec> } },
  ): Promise<void> {
    const available = await context.proxmox.getAvailableResources(node);

    if (
      required.cpu > available.cpu ||
      required.memoryMB > available.memoryMB ||
      required.storageMB > available.storageMB
    ) {
      throw new InsufficientResourcesError(required, available);
    }
  }

  protected createRollbackTracker(): RollbackTracker {
    return new RollbackTracker();
  }
}
