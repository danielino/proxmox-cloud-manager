import { describe, it, expect } from 'vitest';
import { hasPermission, type Permission } from '../../../src/core/auth/rbac.js';

describe('RBAC permissions', () => {
  const adminPermissions: Permission[] = [
    'clusters:read', 'clusters:write', 'clusters:delete',
    'services:write', 'services:delete', 'users:write', 'audit:read',
  ];

  const operatorPermissions: Permission[] = [
    'clusters:read', 'services:write', 'services:scale',
    'networks:write', 'firewall:write',
  ];

  const developerPermissions: Permission[] = [
    'clusters:read', 'services:read', 'networks:read',
  ];

  const developerForbidden: Permission[] = [
    'clusters:write', 'services:write', 'users:write', 'audit:read',
  ];

  it('admin has all permissions', () => {
    for (const p of adminPermissions) {
      expect(hasPermission('admin', p), `admin should have ${p}`).toBe(true);
    }
  });

  it('operator has operational permissions', () => {
    for (const p of operatorPermissions) {
      expect(hasPermission('operator', p), `operator should have ${p}`).toBe(true);
    }
  });

  it('operator cannot manage users or delete clusters', () => {
    expect(hasPermission('operator', 'users:write')).toBe(false);
    expect(hasPermission('operator', 'clusters:delete')).toBe(false);
    expect(hasPermission('operator', 'services:delete')).toBe(false);
  });

  it('developer has read-only permissions', () => {
    for (const p of developerPermissions) {
      expect(hasPermission('developer', p), `developer should have ${p}`).toBe(true);
    }
  });

  it('developer cannot write or delete', () => {
    for (const p of developerForbidden) {
      expect(hasPermission('developer', p), `developer should NOT have ${p}`).toBe(false);
    }
  });
});
