import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { IPaaSPlugin, PluginMetadataManifest, SystemContext } from '@cloud-manager/shared';
import { validatePluginConfig } from './config-validator.js';
import { PluginNotFoundError } from '../errors.js';

interface ManifestJson extends PluginMetadataManifest {
  entrypoint: string; // relative path to plugin module
}

interface RegistryEntry {
  manifest: ManifestJson;
  plugin: IPaaSPlugin;
}

export class PluginRegistry {
  private readonly plugins = new Map<string, RegistryEntry>();

  async loadFromDirectory(pluginsDir: string, context: SystemContext): Promise<void> {
    const resolvedDir = resolve(pluginsDir);
    let entries: string[];
    try {
      entries = await readdir(resolvedDir);
    } catch {
      return; // Plugins directory doesn't exist yet
    }

    for (const entry of entries) {
      const manifestPath = join(resolvedDir, entry, 'manifest.json');
      try {
        const raw = await readFile(manifestPath, 'utf-8');
        const manifest = JSON.parse(raw) as ManifestJson;

        const pluginModule = await import(
          join(resolvedDir, entry, manifest.entrypoint)
        ) as { default: new () => IPaaSPlugin };
        const plugin = new pluginModule.default();

        const validation = await plugin.validate(context);
        if (!validation.ok) {
          console.warn(`[plugin-registry] Plugin '${manifest.name}' validation failed:`, validation.errors);
          continue;
        }

        await plugin.initialize(context);
        this.plugins.set(manifest.name, { manifest, plugin });
        console.info(`[plugin-registry] Loaded plugin '${manifest.name}' v${manifest.version}`);
      } catch (err) {
        console.warn(`[plugin-registry] Failed to load plugin at '${entry}':`, err);
      }
    }
  }

  get(name: string): IPaaSPlugin {
    const entry = this.plugins.get(name);
    if (!entry) throw new PluginNotFoundError(name);
    return entry.plugin;
  }

  getManifest(name: string): ManifestJson {
    const entry = this.plugins.get(name);
    if (!entry) throw new PluginNotFoundError(name);
    return entry.manifest;
  }

  list(): ManifestJson[] {
    return Array.from(this.plugins.values()).map((e) => e.manifest);
  }

  has(name: string): boolean {
    return this.plugins.has(name);
  }

  validateConfig(pluginName: string, config: Record<string, unknown>): void {
    const manifest = this.getManifest(pluginName);
    validatePluginConfig(pluginName, manifest.configSchema, config);
  }

  async shutdownAll(): Promise<void> {
    for (const [name, entry] of this.plugins.entries()) {
      try {
        await entry.plugin.shutdown();
      } catch (err) {
        console.warn(`[plugin-registry] Error shutting down '${name}':`, err);
      }
    }
    this.plugins.clear();
  }
}

// Singleton
export const pluginRegistry = new PluginRegistry();
