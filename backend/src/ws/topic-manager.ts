import type { WebSocket } from '@fastify/websocket';
import type { WSServerMessage } from '@cloud-manager/shared';

type ClientId = string;

export class TopicManager {
  // topic → Set of clientIds
  private readonly subscriptions = new Map<string, Set<ClientId>>();
  // clientId → socket
  private readonly clients = new Map<ClientId, WebSocket>();
  // clientId → Set of topics
  private readonly clientTopics = new Map<ClientId, Set<string>>();

  addClient(clientId: ClientId, socket: WebSocket): void {
    this.clients.set(clientId, socket);
    this.clientTopics.set(clientId, new Set());
  }

  removeClient(clientId: ClientId): void {
    const topics = this.clientTopics.get(clientId) ?? new Set();
    for (const topic of topics) {
      this.subscriptions.get(topic)?.delete(clientId);
      if (this.subscriptions.get(topic)?.size === 0) {
        this.subscriptions.delete(topic);
      }
    }
    this.clients.delete(clientId);
    this.clientTopics.delete(clientId);
  }

  subscribe(clientId: ClientId, topic: string): void {
    if (!this.clients.has(clientId)) return;

    if (!this.subscriptions.has(topic)) {
      this.subscriptions.set(topic, new Set());
    }
    this.subscriptions.get(topic)!.add(clientId);
    this.clientTopics.get(clientId)!.add(topic);
  }

  unsubscribe(clientId: ClientId, topic: string): void {
    this.subscriptions.get(topic)?.delete(clientId);
    this.clientTopics.get(clientId)?.delete(topic);
  }

  emit<T>(topic: string, message: WSServerMessage<T>): void {
    const subscribers = this.subscriptions.get(topic);
    if (!subscribers || subscribers.size === 0) return;

    const payload = JSON.stringify(message);
    for (const clientId of subscribers) {
      const socket = this.clients.get(clientId);
      if (socket && socket.readyState === socket.OPEN) {
        socket.send(payload);
      }
    }
  }

  getSubscriberCount(topic: string): number {
    return this.subscriptions.get(topic)?.size ?? 0;
  }

  getClientCount(): number {
    return this.clients.size;
  }
}

// Singleton
export const topicManager = new TopicManager();
