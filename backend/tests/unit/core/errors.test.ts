import { describe, it, expect } from 'vitest';
import {
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  ValidationError,
  InsufficientResourcesError,
  PluginNotFoundError,
  ConfigValidationError,
  ProvisioningError,
  InvalidTransitionError,
  ProxmoxApiError,
  CidrOverlapError,
  NetworkHasServicesError,
} from '../../../src/core/errors.js';

describe('PaaSError hierarchy', () => {
  it('UnauthorizedError has correct code/status/retryable', () => {
    const err = new UnauthorizedError();
    expect(err.code).toBe('UNAUTHORIZED');
    expect(err.httpStatus).toBe(401);
    expect(err.retryable).toBe(false);
    expect(err.message).toBe('Authentication required');
  });

  it('ForbiddenError formats action message', () => {
    const err = new ForbiddenError('clusters:delete');
    expect(err.code).toBe('FORBIDDEN');
    expect(err.httpStatus).toBe(403);
    expect(err.message).toContain('clusters:delete');
  });

  it('NotFoundError formats resource + id', () => {
    const err = new NotFoundError('Cluster', 'abc-123');
    expect(err.code).toBe('NOT_FOUND');
    expect(err.httpStatus).toBe(404);
    expect(err.message).toBe("Cluster 'abc-123' not found");
  });

  it('ValidationError includes fieldErrors in toJSON', () => {
    const err = new ValidationError('Invalid input', { name: ['required'] });
    const json = err.toJSON();
    expect(json.error.code).toBe('VALIDATION_ERROR');
    expect(json.error.details?.fields).toEqual({ name: ['required'] });
  });

  it('InsufficientResourcesError includes required/available in toJSON', () => {
    const err = new InsufficientResourcesError(
      { cpu: 4, memoryMB: 8192, storageMB: 20000 },
      { cpu: 2, memoryMB: 4096, storageMB: 10000 },
    );
    expect(err.code).toBe('INSUFFICIENT_RESOURCES');
    expect(err.httpStatus).toBe(422);
    const json = err.toJSON();
    expect(json.error.details?.required).toBeDefined();
    expect(json.error.details?.available).toBeDefined();
  });

  it('ProxmoxApiError is retryable for 5xx', () => {
    const err500 = new ProxmoxApiError(503, null, '/nodes', 'Service unavailable');
    expect(err500.retryable).toBe(true);

    const err400 = new ProxmoxApiError(404, null, '/nodes', 'Not found');
    expect(err400.retryable).toBe(false);
    expect(err400.httpStatus).toBe(502);
  });

  it('InvalidTransitionError includes state info in message', () => {
    const err = new InvalidTransitionError('svc-1', 'running', 'PROVISION_COMPLETE');
    expect(err.code).toBe('OPERATION_IN_PROGRESS');
    expect(err.message).toContain('running');
    expect(err.message).toContain('PROVISION_COMPLETE');
  });

  it('CidrOverlapError has CONFLICT code', () => {
    const err = new CidrOverlapError('10.0.1.0/24', '10.0.0.0/16');
    expect(err.code).toBe('CONFLICT');
    expect(err.httpStatus).toBe(409);
    expect(err.message).toContain('10.0.1.0/24');
  });

  it('NetworkHasServicesError includes service count', () => {
    const err = new NetworkHasServicesError('net-prod', 3);
    expect(err.serviceCount).toBe(3);
    expect(err.message).toContain('3 service(s)');
  });

  it('PluginNotFoundError formats plugin name', () => {
    const err = new PluginNotFoundError('postgresql');
    expect(err.code).toBe('PLUGIN_ERROR');
    expect(err.message).toContain('postgresql');
  });

  it('ConfigValidationError includes ajv errors in toJSON', () => {
    const ajvErrors = [{ message: 'required property missing' }];
    const err = new ConfigValidationError('postgresql', ajvErrors);
    const json = err.toJSON();
    expect(json.error.details?.validationErrors).toEqual(ajvErrors);
  });

  it('all errors are instanceof Error', () => {
    const errors = [
      new UnauthorizedError(),
      new ForbiddenError(),
      new NotFoundError('Resource'),
      new ConflictError('Conflict'),
      new ValidationError('Validation'),
      new PluginNotFoundError('plugin'),
      new ProvisioningError('svc', new Error('cause')),
      new InvalidTransitionError('svc', 'running', 'START'),
      new ProxmoxApiError(500, null, '/', 'error'),
      new CidrOverlapError('10.0.0.0/24', '10.0.0.0/16'),
      new NetworkHasServicesError('net', 1),
    ];
    for (const err of errors) {
      expect(err).toBeInstanceOf(Error);
    }
  });
});
