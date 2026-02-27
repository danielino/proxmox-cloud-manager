import { ProxmoxClient, type ProxmoxClientConfig } from './client.js';
import { NotFoundError } from '../errors.js';

export interface ClusterRegistration {
  id: string;
  name: string;
  endpoints: Array<{ host: string; port: number }>;
  apiTokenId: string;
  apiTokenSecret: string;
  tlsVerify: boolean;
  tlsFingerprint?: string;
}

interface ClusterEntry {
  registration: ClusterRegistration;
  clients: ProxmoxClient[]; // one per endpoint for failover
  activeIndex: number;
}

export class ClusterManager {
  private readonly clusters = new Map<string, ClusterEntry>();

  register(registration: ClusterRegistration): void {
    const clients = registration.endpoints.map(
      ({ host, port }) =>
        new ProxmoxClient({
          baseUrl: `https://${host}:${port}`,
          apiTokenId: registration.apiTokenId,
          apiTokenSecret: registration.apiTokenSecret,
          tlsVerify: registration.tlsVerify,
          tlsFingerprint: registration.tlsFingerprint,
        }),
    );

    this.clusters.set(registration.id, {
      registration,
      clients,
      activeIndex: 0,
    });
  }

  remove(clusterId: string): void {
    this.clusters.delete(clusterId);
  }

  getClient(clusterId: string): ProxmoxClient {
    const entry = this.clusters.get(clusterId);
    if (!entry) throw new NotFoundError('Cluster', clusterId);
    return entry.clients[entry.activeIndex];
  }

  /**
   * Tries the active client; on 5xx/connection error, fails over to next endpoint.
   */
  async withFailover<T>(
    clusterId: string,
    fn: (client: ProxmoxClient) => Promise<T>,
  ): Promise<T> {
    const entry = this.clusters.get(clusterId);
    if (!entry) throw new NotFoundError('Cluster', clusterId);

    const startIndex = entry.activeIndex;
    const count = entry.clients.length;

    for (let i = 0; i < count; i++) {
      const idx = (startIndex + i) % count;
      const client = entry.clients[idx];
      try {
        const result = await fn(client);
        entry.activeIndex = idx; // promote successful endpoint
        return result;
      } catch (err: unknown) {
        const isRetryable =
          (err as { retryable?: boolean }).retryable === true ||
          (err as { code?: string }).code === 'ECONNREFUSED' ||
          (err as { code?: string }).code === 'ETIMEDOUT';

        if (!isRetryable || i === count - 1) throw err;
      }
    }

    throw new Error(`All endpoints for cluster ${clusterId} failed`);
  }

  listClusters(): ClusterRegistration[] {
    return Array.from(this.clusters.values()).map((e) => e.registration);
  }

  has(clusterId: string): boolean {
    return this.clusters.has(clusterId);
  }
}

// Singleton
export const clusterManager = new ClusterManager();
