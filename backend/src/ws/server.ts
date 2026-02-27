import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { WSClientMessage } from '@cloud-manager/shared';
import { verifyToken } from '../core/auth/jwt.js';
import { topicManager } from './topic-manager.js';

export async function registerWebSocketServer(app: FastifyInstance): Promise<void> {
  app.get('/ws', { websocket: true }, (socket, request) => {
    // Authenticate via query param token (WS can't set headers easily)
    const token = (request.query as Record<string, string>)['token'];
    let clientId: string;

    try {
      const payload = verifyToken(token ?? '');
      clientId = payload.sub;
    } catch {
      socket.send(JSON.stringify({ error: 'Unauthorized' }));
      socket.close(1008, 'Unauthorized');
      return;
    }

    topicManager.addClient(clientId + ':' + randomUUID(), socket);
    const instanceId = clientId + ':' + randomUUID();
    topicManager.addClient(instanceId, socket);

    socket.on('message', (raw: Buffer | ArrayBuffer | Buffer[]) => {
      try {
        const message = JSON.parse(raw.toString()) as WSClientMessage;
        if (message.action === 'subscribe') {
          topicManager.subscribe(instanceId, message.topic);
        } else if (message.action === 'unsubscribe') {
          topicManager.unsubscribe(instanceId, message.topic);
        }
      } catch {
        // Ignore malformed messages
      }
    });

    socket.on('close', () => {
      topicManager.removeClient(instanceId);
    });

    socket.on('error', () => {
      topicManager.removeClient(instanceId);
    });
  });
}
