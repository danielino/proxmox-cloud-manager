import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { clusterManager } from '../core/proxmox/cluster-manager.js';

export async function registerVncProxy(app: FastifyInstance): Promise<void> {
  app.get('/vnc-proxy', { websocket: true }, (socket, request) => {
    const q = request.query as Record<string, string>;
    const { clusterId, vmid, node, type = 'qemu', port, ticket } = q;

    if (!clusterId || !vmid || !node || !port || !ticket) {
      socket.close(1008, 'Missing required params');
      return;
    }

    // Get cluster config for credentials + host
    const clusters = clusterManager.listClusters();
    const cluster = clusters.find((c) => c.id === clusterId);
    if (!cluster) {
      socket.close(1008, 'Cluster not found');
      return;
    }

    const host = cluster.endpoints[0]?.host ?? node;
    const proxmoxUrl = `wss://${host}:8006/api2/json/nodes/${node}/${type}/${vmid}/vncwebsocket?port=${port}&vncticket=${encodeURIComponent(ticket)}`;

    app.log.info({ proxmoxUrl, clusterId, vmid, node, type }, '[vnc-proxy] connecting upstream');

    const upstream = new WebSocket(proxmoxUrl, ['binary'], {
      rejectUnauthorized: false,
      headers: {
        Authorization: `PVEAPIToken=${cluster.apiTokenId}=${cluster.apiTokenSecret}`,
      },
    });

    upstream.on('open', () => {
      app.log.info('[vnc-proxy] upstream connected');
      socket.on('message', (data: Buffer | string) => {
        if (upstream.readyState === WebSocket.OPEN) {
          upstream.send(data);
        }
      });
    });

    upstream.on('message', (data: Buffer | string) => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(data);
      }
    });

    upstream.on('unexpected-response', (_req, res) => {
      app.log.error({ status: res.statusCode, headers: res.headers }, '[vnc-proxy] unexpected HTTP response from Proxmox');
      socket.close(1011, `Proxmox rejected connection: HTTP ${res.statusCode}`);
    });

    upstream.on('close', (code: number, reason: Buffer) => {
      app.log.info({ code, reason: reason.toString() }, '[vnc-proxy] upstream closed');
      socket.close(code);
    });

    upstream.on('error', (err: Error) => {
      app.log.error({ err: err.message }, '[vnc-proxy] upstream error');
      socket.close(1011, 'Upstream error');
    });

    socket.on('close', () => upstream.close());
    socket.on('error', () => upstream.close());
  });
}
