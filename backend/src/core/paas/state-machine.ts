import type { ServiceState, ServiceEvent } from '@cloud-manager/shared';
import { InvalidTransitionError } from '../errors.js';

type ServiceEventType = ServiceEvent['type'];

// Typed transition table per data-model.md
type TransitionMap = Partial<Record<ServiceEventType, ServiceState>>;

const TRANSITIONS: Record<ServiceState, TransitionMap> = {
  provisioning: {
    PROVISION_COMPLETE: 'running',
    PROVISION_FAILED: 'destroyed',
  },
  running: {
    STOP: 'stopped',
    SCALE_START: 'scaling',
    ERROR_DETECTED: 'error',
    MAINTENANCE_START: 'maintenance',
    HEALTH_DEGRADED: 'degraded',
    MIGRATE_START: 'migrating',
    DESTROY: 'destroyed',
  },
  stopped: {
    START: 'running',
    DESTROY: 'destroyed',
    MAINTENANCE_START: 'maintenance',
  },
  scaling: {
    SCALE_COMPLETE: 'running',
    SCALE_FAILED: 'error',
  },
  error: {
    RECOVERY_START: 'recovering',
    DESTROY: 'destroyed',
  },
  maintenance: {
    MAINTENANCE_COMPLETE: 'running',
    ERROR_DETECTED: 'error',
  },
  degraded: {
    HEALTH_RESTORED: 'running',
    RECOVERY_START: 'recovering',
    ERROR_DETECTED: 'error',
    MIGRATE_START: 'migrating',
    DESTROY: 'destroyed',
  },
  recovering: {
    RECOVERY_COMPLETE: 'running',
    RECOVERY_FAILED: 'error',
  },
  migrating: {
    MIGRATE_COMPLETE: 'running',
    MIGRATE_FAILED: 'error',
  },
  destroyed: {},
};

export class ServiceStateMachine {
  constructor(
    private readonly serviceId: string,
    private currentState: ServiceState,
  ) {}

  get state(): ServiceState {
    return this.currentState;
  }

  private resolveEventType(event: ServiceEvent | ServiceEventType): ServiceEventType {
    return typeof event === 'string' ? event : event.type;
  }

  canTransition(event: ServiceEvent | ServiceEventType): boolean {
    return this.resolveEventType(event) in (TRANSITIONS[this.currentState] ?? {});
  }

  allowedEvents(): ServiceEventType[] {
    return Object.keys(TRANSITIONS[this.currentState] ?? {}) as ServiceEventType[];
  }

  transition(event: ServiceEvent | ServiceEventType): ServiceState {
    const eventType = this.resolveEventType(event);
    const nextState = TRANSITIONS[this.currentState]?.[eventType];
    if (nextState === undefined) {
      throw new InvalidTransitionError(this.serviceId, this.currentState, eventType);
    }
    const previous = this.currentState;
    this.currentState = nextState;
    return previous;
  }
}

export { TRANSITIONS };
