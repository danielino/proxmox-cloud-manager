import type { ResourceSpec, RollbackReport } from '@cloud-manager/shared';

// ─── Base error ───────────────────────────────────────────────────────────────

export abstract class PaaSError extends Error {
  abstract readonly code: string;
  abstract readonly retryable: boolean;
  abstract readonly httpStatus: number;

  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
      },
    };
  }
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export class UnauthorizedError extends PaaSError {
  readonly code = 'UNAUTHORIZED';
  readonly retryable = false;
  readonly httpStatus = 401;
  constructor(message = 'Authentication required') {
    super(message);
  }
}

export class ForbiddenError extends PaaSError {
  readonly code = 'FORBIDDEN';
  readonly retryable = false;
  readonly httpStatus = 403;
  constructor(action?: string) {
    super(action ? `Insufficient permissions to: ${action}` : 'Insufficient permissions');
  }
}

// ─── Not found ────────────────────────────────────────────────────────────────

export class NotFoundError extends PaaSError {
  readonly code = 'NOT_FOUND';
  readonly retryable = false;
  readonly httpStatus = 404;
  constructor(resource: string, id?: string) {
    super(id ? `${resource} '${id}' not found` : `${resource} not found`);
  }
}

// ─── Conflict ─────────────────────────────────────────────────────────────────

export class ConflictError extends PaaSError {
  readonly code = 'CONFLICT';
  readonly retryable = false;
  readonly httpStatus = 409;
  constructor(message: string) {
    super(message);
  }
}

// ─── Validation ───────────────────────────────────────────────────────────────

export class ValidationError extends PaaSError {
  readonly code = 'VALIDATION_ERROR';
  readonly retryable = false;
  readonly httpStatus = 400;

  constructor(
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.fieldErrors ? { fields: this.fieldErrors } : undefined,
      },
    };
  }
}

// ─── Resources ────────────────────────────────────────────────────────────────

export class InsufficientResourcesError extends PaaSError {
  readonly code = 'INSUFFICIENT_RESOURCES';
  readonly retryable = false;
  readonly httpStatus = 422;

  constructor(
    public readonly required: ResourceSpec,
    public readonly available: ResourceSpec,
  ) {
    super('Not enough resources available on cluster');
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: { required: this.required, available: this.available },
      },
    };
  }
}

// ─── Plugin ───────────────────────────────────────────────────────────────────

export class PluginNotFoundError extends PaaSError {
  readonly code = 'PLUGIN_ERROR';
  readonly retryable = false;
  readonly httpStatus = 400;
  constructor(pluginName: string) {
    super(`Plugin '${pluginName}' not found or unavailable`);
  }
}

export class ConfigValidationError extends PaaSError {
  readonly code = 'VALIDATION_ERROR';
  readonly retryable = false;
  readonly httpStatus = 400;

  constructor(
    pluginName: string,
    public readonly ajvErrors: unknown[],
  ) {
    super(`Invalid configuration for plugin '${pluginName}'`);
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: { validationErrors: this.ajvErrors },
      },
    };
  }
}

// ─── Provisioning ─────────────────────────────────────────────────────────────

export class ProvisioningError extends PaaSError {
  readonly code = 'PLUGIN_ERROR';
  readonly retryable = false;
  readonly httpStatus = 500;

  constructor(
    public readonly serviceName: string,
    public readonly cause: unknown,
    public readonly rollbackReport?: RollbackReport,
  ) {
    super(`Provisioning failed for '${serviceName}'`);
  }
}

export class InvalidTransitionError extends PaaSError {
  readonly code = 'OPERATION_IN_PROGRESS';
  readonly retryable = false;
  readonly httpStatus = 409;

  constructor(serviceId: string, currentState: string, event: string) {
    super(
      `Cannot apply event '${event}' to service '${serviceId}' in state '${currentState}'`,
    );
  }
}

// ─── Proxmox ──────────────────────────────────────────────────────────────────

export class ProxmoxApiError extends PaaSError {
  readonly code = 'PROXMOX_ERROR';
  readonly retryable: boolean;
  readonly httpStatus = 502;

  constructor(
    public readonly statusCode: number,
    public readonly proxmoxErrors: Record<string, string> | null,
    public readonly endpoint: string,
    message: string,
  ) {
    super(`Proxmox API error on ${endpoint}: ${message}`);
    // 5xx from Proxmox are retryable, 4xx are not
    this.retryable = statusCode >= 500;
  }
}

// ─── SDN ──────────────────────────────────────────────────────────────────────

export class CidrOverlapError extends PaaSError {
  readonly code = 'CONFLICT';
  readonly retryable = false;
  readonly httpStatus = 409;

  constructor(cidr: string, conflictsWith: string) {
    super(`CIDR '${cidr}' overlaps with existing network '${conflictsWith}'`);
  }
}

export class NetworkHasServicesError extends PaaSError {
  readonly code = 'CONFLICT';
  readonly retryable = false;
  readonly httpStatus = 409;

  constructor(
    networkName: string,
    public readonly serviceCount: number,
  ) {
    super(
      `Cannot delete network '${networkName}': ${serviceCount} service(s) still connected`,
    );
  }
}
