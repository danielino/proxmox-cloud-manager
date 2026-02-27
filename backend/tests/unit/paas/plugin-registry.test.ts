import { describe, it, expect } from 'vitest';
import { PluginRegistry } from '../../../src/core/paas/plugin-registry.js';
import { PluginNotFoundError } from '../../../src/core/errors.js';

describe('PluginRegistry', () => {
  it('throws PluginNotFoundError for unknown plugin', () => {
    const registry = new PluginRegistry();
    expect(() => registry.get('unknown')).toThrow(PluginNotFoundError);
  });

  it('has() returns false for unknown plugin', () => {
    const registry = new PluginRegistry();
    expect(registry.has('nonexistent')).toBe(false);
  });

  it('list() returns empty array when no plugins loaded', () => {
    const registry = new PluginRegistry();
    expect(registry.list()).toEqual([]);
  });

  it('loadFromDirectory is a no-op for non-existent directory', async () => {
    const registry = new PluginRegistry();
    const context = {
      coreVersion: '1.0.0',
      proxmox: {} as never,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    };
    await expect(
      registry.loadFromDirectory('/tmp/nonexistent-plugins-dir-xyz', context),
    ).resolves.not.toThrow();
  });
});
