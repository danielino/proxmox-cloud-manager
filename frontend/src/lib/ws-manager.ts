import type { WSClientMessage, WSServerMessage } from '@cloud-manager/shared';
import { queryClient } from './query-client';

type TopicHandler = (message: WSServerMessage) => void;

const WS_URL = import.meta.env.VITE_WS_URL ?? `ws://${window.location.host}/ws`;

const INITIAL_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 30_000;

export class WsManager {
  private socket: WebSocket | null = null;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = INITIAL_RECONNECT_MS;
  private readonly handlers = new Map<string, Set<TopicHandler>>();
  private pendingSubscriptions = new Set<string>();
  private connected = false;

  connect(token: string): void {
    if (this.socket?.readyState === WebSocket.OPEN) return;

    this.socket = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);

    this.socket.onopen = () => {
      this.connected = true;
      this.reconnectDelay = INITIAL_RECONNECT_MS;

      // Re-subscribe to all active topics
      for (const topic of this.pendingSubscriptions) {
        this.sendSubscribe(topic);
      }
    };

    this.socket.onmessage = (event: MessageEvent) => {
      try {
        const message = JSON.parse(event.data as string) as WSServerMessage;
        this.dispatch(message);
      } catch {
        // Ignore malformed messages
      }
    };

    this.socket.onclose = () => {
      this.connected = false;
      this.scheduleReconnect(token);
    };

    this.socket.onerror = () => {
      this.socket?.close();
    };
  }

  disconnect(): void {
    if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
    this.socket?.close();
    this.socket = null;
    this.connected = false;
  }

  subscribe(topic: string, handler: TopicHandler): () => void {
    if (!this.handlers.has(topic)) {
      this.handlers.set(topic, new Set());
    }
    this.handlers.get(topic)!.add(handler);
    this.pendingSubscriptions.add(topic);

    if (this.connected) {
      this.sendSubscribe(topic);
    }

    return () => this.unsubscribe(topic, handler);
  }

  private unsubscribe(topic: string, handler: TopicHandler): void {
    const set = this.handlers.get(topic);
    if (!set) return;

    set.delete(handler);
    if (set.size === 0) {
      this.handlers.delete(topic);
      this.pendingSubscriptions.delete(topic);
      this.sendUnsubscribe(topic);
    }
  }

  private dispatch(message: WSServerMessage): void {
    const handlers = this.handlers.get(message.topic);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(message);
    }
  }

  private sendSubscribe(topic: string): void {
    this.send({ action: 'subscribe', topic });
  }

  private sendUnsubscribe(topic: string): void {
    this.send({ action: 'unsubscribe', topic });
  }

  private send(message: WSClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private scheduleReconnect(token: string): void {
    const jitter = Math.random() * 1_000;
    const delay = this.reconnectDelay + jitter;

    this.reconnectTimeout = setTimeout(() => {
      this.connect(token);
    }, delay);

    this.reconnectDelay = Math.min(this.reconnectDelay * 2, MAX_RECONNECT_MS);
  }

  invalidateQuery(queryKey: readonly unknown[]): void {
    queryClient.invalidateQueries({ queryKey: queryKey as unknown[] });
  }
}

export const wsManager = new WsManager();
