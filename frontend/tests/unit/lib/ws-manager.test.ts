import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { WsManager } from '../../../src/lib/ws-manager';

// Mock WebSocket
class MockWebSocket {
  static OPEN = 1;
  readyState = MockWebSocket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send = vi.fn();
  close = vi.fn(() => { this.onclose?.(); });
  simulateMessage(data: unknown) { this.onmessage?.({ data: JSON.stringify(data) }); }
  simulateOpen() { this.onopen?.(); }
}

vi.stubGlobal('WebSocket', MockWebSocket);
vi.stubGlobal('window', { location: { host: 'localhost:3001' } });

describe('WsManager', () => {
  let mgr: WsManager;
  let mockSocket: MockWebSocket;

  beforeEach(() => {
    mgr = new WsManager();
    vi.spyOn(globalThis, 'WebSocket' as never).mockImplementation(() => {
      mockSocket = new MockWebSocket();
      return mockSocket;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('connect opens a WebSocket', () => {
    mgr.connect('test-token');
    expect(mockSocket).toBeDefined();
  });

  it('subscribe registers handler and sends subscribe on open', () => {
    mgr.connect('test-token');
    mockSocket.simulateOpen();

    const handler = vi.fn();
    mgr.subscribe('services.s1.state', handler);

    expect(mockSocket.send).toHaveBeenCalledWith(
      JSON.stringify({ action: 'subscribe', topic: 'services.s1.state' }),
    );
  });

  it('dispatches message to subscribed handler', () => {
    mgr.connect('test-token');
    mockSocket.simulateOpen();

    const handler = vi.fn();
    mgr.subscribe('alerts', handler);

    const message = { topic: 'alerts', event: 'alert.triggered', payload: {}, timestamp: 0 };
    mockSocket.simulateMessage(message);

    expect(handler).toHaveBeenCalledWith(message);
  });

  it('does not dispatch to unsubscribed handler', () => {
    mgr.connect('test-token');
    mockSocket.simulateOpen();

    const handler = vi.fn();
    const unsubscribe = mgr.subscribe('alerts', handler);
    unsubscribe();

    mockSocket.simulateMessage({ topic: 'alerts', event: 'error', payload: {}, timestamp: 0 });
    expect(handler).not.toHaveBeenCalled();
  });

  it('disconnect closes the socket', () => {
    mgr.connect('test-token');
    mgr.disconnect();
    expect(mockSocket.close).toHaveBeenCalled();
  });
});
