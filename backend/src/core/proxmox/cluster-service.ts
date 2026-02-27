import type { Cluster, ClusterDetail } from '@cloud-manager/shared';
import { ProxmoxClient } from './client.js';
import { clusterManager } from './cluster-manager.js';
import {
  insertCluster,
  getClusterById,
  listClusters,
  deleteCluster,
  updateClusterStatus,
  getClusterSecrets,
  grantClusterAccess,
} from '../../db/queries/clusters.js';
import type { CreateClusterRequest } from '@cloud-manager/shared';

interface ClusterStatusResponse {
  id: string;
  nodes: number;
  quorate: number;
  version: number;
}

interface VersionResponse {
  version: string;
  release: string;
  repoid: string;
}

export async function registerCluster(
  req: CreateClusterRequest,
  creatorUserId: string,
): Promise<ClusterDetail> {
  // Validate connection before persisting
  const testClient = new ProxmoxClient({
    baseUrl: `https://${req.endpoints[0].host}:${req.endpoints[0].port}`,
    apiTokenId: req.apiTokenId,
    apiTokenSecret: req.apiTokenSecret,
    tlsVerify: req.tlsVerify,
  });

  let proxmoxVersion: string | null = null;
  try {
    const versionInfo = await testClient.get<VersionResponse>('/version');
    proxmoxVersion = versionInfo.version;
  } catch {
    throw new Error(`Cannot connect to Proxmox at ${req.endpoints[0].host}: check credentials and network`);
  }

  const cluster = await insertCluster({
    name: req.name,
    endpoints: req.endpoints,
    apiTokenId: req.apiTokenId,
    apiTokenSecret: req.apiTokenSecret,
    tlsVerify: req.tlsVerify,
  });

  // Register in cluster manager for runtime use
  clusterManager.register({
    id: cluster.id,
    name: cluster.name,
    endpoints: req.endpoints,
    apiTokenId: req.apiTokenId,
    apiTokenSecret: req.apiTokenSecret,
    tlsVerify: req.tlsVerify,
  });

  await updateClusterStatus(cluster.id, 'connected', proxmoxVersion);

  // Grant access to creator
  await grantClusterAccess(creatorUserId, cluster.id);

  return { ...cluster, status: 'connected', proxmoxVersion };
}

export async function getCluster(id: string): Promise<ClusterDetail> {
  return getClusterById(id);
}

export async function getClusters(userId: string, role: string): Promise<Cluster[]> {
  // Admins see all clusters, others see only their accessible clusters
  return role === 'admin' ? listClusters() : listClusters(userId);
}

export async function removeCluster(id: string): Promise<void> {
  clusterManager.remove(id);
  await deleteCluster(id);
}

export async function initClusterConnections(): Promise<void> {
  const clusters = await listClusters();
  for (const cluster of clusters) {
    try {
      const secrets = await getClusterSecrets(cluster.id);
      clusterManager.register({
        id: cluster.id,
        name: cluster.name,
        endpoints: secrets.endpoints,
        apiTokenId: secrets.apiTokenId,
        apiTokenSecret: secrets.apiTokenSecret,
        tlsVerify: secrets.tlsVerify,
        tlsFingerprint: secrets.tlsFingerprint,
      });
    } catch (err) {
      console.warn(`[cluster-service] Failed to init cluster ${cluster.id}:`, err);
    }
  }
}
