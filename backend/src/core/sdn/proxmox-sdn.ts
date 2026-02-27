import { clusterManager } from '../proxmox/cluster-manager.js';

export interface ProxmoxSdnConfig {
  clusterId: string;
}

export class ProxmoxSdnAdapter {
  constructor(private readonly clusterId: string) {}

  async createNetwork(params: {
    zoneId: string;
    vnetId: string;
    vni: number;
    cidr: string;
    gateway: string;
  }): Promise<void> {
    const client = clusterManager.getClient(this.clusterId);

    // Step 1: Create VXLAN zone
    await client.post('/cluster/sdn/zones', {
      type: 'vxlan',
      zone: params.zoneId,
      vxlan_port: 4789,
      bridge: 'vmbr0',
      mtu: 1450,
    });

    let vnetCreated = false;

    try {
      // Step 2: Create VNet
      await client.post('/cluster/sdn/vnets', {
        vnet: params.vnetId,
        zone: params.zoneId,
        tag: params.vni,
      });

      vnetCreated = true;

      // Step 3: Create subnet
      await client.post(`/cluster/sdn/vnets/${params.vnetId}/subnets`, {
        subnet: params.cidr,
        type: 'subnet',
        gateway: params.gateway,
        snat: 0,
      });
    } catch (err) {
      // Attempt cleanup on failure
      try {
        if (vnetCreated) {
          await client.delete(`/cluster/sdn/vnets/${params.vnetId}`);
        }
      } catch {
        // ignore cleanup errors
      }

      try {
        await client.delete(`/cluster/sdn/zones/${params.zoneId}`);
      } catch {
        // ignore cleanup errors
      }

      throw err;
    }

    // Step 4: Apply pending changes
    await this.applyChanges();
  }

  async deleteNetwork(params: { zoneId: string; vnetId: string }): Promise<void> {
    const client = clusterManager.getClient(this.clusterId);

    // Step 1: Delete VNet
    try {
      await client.delete(`/cluster/sdn/vnets/${params.vnetId}`);
    } catch (err) {
      console.warn(`[sdn] Failed to delete vnet ${params.vnetId}:`, err);
    }

    // Step 2: Delete Zone
    try {
      await client.delete(`/cluster/sdn/zones/${params.zoneId}`);
    } catch (err) {
      console.warn(`[sdn] Failed to delete zone ${params.zoneId}:`, err);
    }

    // Step 3: Apply changes
    await this.applyChanges();
  }

  async applyChanges(): Promise<void> {
    const client = clusterManager.getClient(this.clusterId);
    await client.put('/cluster/sdn', {});
  }
}
