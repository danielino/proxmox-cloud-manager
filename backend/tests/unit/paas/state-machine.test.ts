import { describe, it, expect } from 'vitest';
import { ServiceStateMachine } from '../../../src/core/paas/state-machine.js';
import { InvalidTransitionError } from '../../../src/core/errors.js';

describe('ServiceStateMachine', () => {
  it('starts in given state', () => {
    const sm = new ServiceStateMachine('svc-1', 'provisioning');
    expect(sm.state).toBe('provisioning');
  });

  it('transitions provisioning → running on PROVISION_COMPLETE', () => {
    const sm = new ServiceStateMachine('svc-1', 'provisioning');
    sm.transition('PROVISION_COMPLETE');
    expect(sm.state).toBe('running');
  });

  it('transitions provisioning → destroyed on PROVISION_FAILED', () => {
    const sm = new ServiceStateMachine('svc-1', 'provisioning');
    sm.transition('PROVISION_FAILED');
    expect(sm.state).toBe('destroyed');
  });

  it('transitions running → stopped on STOP', () => {
    const sm = new ServiceStateMachine('svc-1', 'running');
    sm.transition('STOP');
    expect(sm.state).toBe('stopped');
  });

  it('transitions running → scaling → running', () => {
    const sm = new ServiceStateMachine('svc-1', 'running');
    sm.transition('SCALE_START');
    expect(sm.state).toBe('scaling');
    sm.transition('SCALE_COMPLETE');
    expect(sm.state).toBe('running');
  });

  it('transitions error → recovering → running', () => {
    const sm = new ServiceStateMachine('svc-1', 'error');
    sm.transition('RECOVERY_START');
    expect(sm.state).toBe('recovering');
    sm.transition('RECOVERY_COMPLETE');
    expect(sm.state).toBe('running');
  });

  it('throws InvalidTransitionError for invalid event', () => {
    const sm = new ServiceStateMachine('svc-1', 'running');
    expect(() => sm.transition('PROVISION_COMPLETE')).toThrow(InvalidTransitionError);
  });

  it('destroyed state has no allowed events', () => {
    const sm = new ServiceStateMachine('svc-1', 'destroyed');
    expect(sm.allowedEvents()).toEqual([]);
  });

  it('canTransition returns correct boolean', () => {
    const sm = new ServiceStateMachine('svc-1', 'running');
    expect(sm.canTransition('STOP')).toBe(true);
    expect(sm.canTransition('PROVISION_COMPLETE')).toBe(false);
  });

  it('allowedEvents returns all valid events for state', () => {
    const sm = new ServiceStateMachine('svc-1', 'running');
    const events = sm.allowedEvents();
    expect(events).toContain('STOP');
    expect(events).toContain('DESTROY');
    expect(events).toContain('SCALE_START');
    expect(events).not.toContain('PROVISION_COMPLETE');
  });
});
