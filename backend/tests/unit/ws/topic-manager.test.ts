import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TopicManager } from '../../../src/ws/topic-manager.js';

function mockSocket(readyState = 1 /* OPEN */): { send: ReturnType<typeof vi.fn>; readyState: number; OPEN: number } {
  return { send: vi.fn(), readyState, OPEN: 1 };
}

describe('TopicManager', () => {
  let mgr: TopicManager;

  beforeEach(() => {
    mgr = new TopicManager();
  });

  it('addClient tracks client', () => {
    const socket = mockSocket();
    mgr.addClient('c1', socket as never);
    expect(mgr.getClientCount()).toBe(1);
  });

  it('removeClient cleans up subscriptions', () => {
    const socket = mockSocket();
    mgr.addClient('c1', socket as never);
    mgr.subscribe('c1', 'services.s1.state');
    mgr.removeClient('c1');
    expect(mgr.getClientCount()).toBe(0);
    expect(mgr.getSubscriberCount('services.s1.state')).toBe(0);
  });

  it('subscribe adds to topic', () => {
    const socket = mockSocket();
    mgr.addClient('c1', socket as never);
    mgr.subscribe('c1', 'services.s1.state');
    expect(mgr.getSubscriberCount('services.s1.state')).toBe(1);
  });

  it('unsubscribe removes from topic', () => {
    const socket = mockSocket();
    mgr.addClient('c1', socket as never);
    mgr.subscribe('c1', 'services.s1.state');
    mgr.unsubscribe('c1', 'services.s1.state');
    expect(mgr.getSubscriberCount('services.s1.state')).toBe(0);
  });

  it('emit sends to all subscribers', () => {
    const s1 = mockSocket();
    const s2 = mockSocket();
    mgr.addClient('c1', s1 as never);
    mgr.addClient('c2', s2 as never);
    mgr.subscribe('c1', 'alerts');
    mgr.subscribe('c2', 'alerts');

    mgr.emit('alerts', { topic: 'alerts', event: 'alert.triggered', payload: {}, timestamp: 0 });

    expect(s1.send).toHaveBeenCalledOnce();
    expect(s2.send).toHaveBeenCalledOnce();
  });

  it('emit does not send to closed sockets', () => {
    const closed = mockSocket(3 /* CLOSED */);
    mgr.addClient('c1', closed as never);
    mgr.subscribe('c1', 'alerts');

    mgr.emit('alerts', { topic: 'alerts', event: 'alert.triggered', payload: {}, timestamp: 0 });

    expect(closed.send).not.toHaveBeenCalled();
  });

  it('emit to topic with no subscribers is a no-op', () => {
    expect(() =>
      mgr.emit('unknown.topic', { topic: 'unknown.topic', event: 'error', payload: {}, timestamp: 0 }),
    ).not.toThrow();
  });
});
