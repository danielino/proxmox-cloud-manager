import type { IpUsage } from '@cloud-manager/shared';
import { listAllocatedIps, allocateIp, releaseIp, releaseResourceIps } from '../../db/queries/ip-allocations.js';

// ─── Manual bit arithmetic helpers ────────────────────────────────────────────

function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, oct) => (acc << 8) | parseInt(oct, 10), 0) >>> 0;
}

function intToIp(n: number): string {
  return [
    (n >>> 24) & 255,
    (n >>> 16) & 255,
    (n >>> 8) & 255,
    n & 255,
  ].join('.');
}

// ─── Pure functions ───────────────────────────────────────────────────────────

export interface CidrInfo {
  network: string;
  prefix: number;
  gateway: string;
  broadcast: string;
  totalUsable: number;
}

export function parseCidr(cidr: string): CidrInfo {
  const [ipPart, prefixPart] = cidr.split('/');
  if (!ipPart || prefixPart === undefined) {
    throw new Error(`Invalid CIDR: ${cidr}`);
  }

  const prefix = parseInt(prefixPart, 10);
  if (isNaN(prefix) || prefix < 0 || prefix > 32) {
    throw new Error(`Invalid prefix length: ${prefixPart}`);
  }

  const ipInt = ipToInt(ipPart);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;

  const networkInt = (ipInt & mask) >>> 0;
  const broadcastInt = (networkInt | (~mask >>> 0)) >>> 0;
  const gatewayInt = (networkInt + 1) >>> 0;

  const totalAddresses = Math.pow(2, 32 - prefix);
  // Subtract network address, gateway, and broadcast
  const totalUsable = Math.max(0, totalAddresses - 3);

  return {
    network: intToIp(networkInt),
    prefix,
    gateway: intToIp(gatewayInt),
    broadcast: intToIp(broadcastInt),
    totalUsable,
  };
}

export function cidrOverlaps(cidr1: string, cidr2: string): boolean {
  const [ip1, prefix1Str] = cidr1.split('/');
  const [ip2, prefix2Str] = cidr2.split('/');

  if (!ip1 || !ip2 || prefix1Str === undefined || prefix2Str === undefined) {
    return false;
  }

  const prefix1 = parseInt(prefix1Str, 10);
  const prefix2 = parseInt(prefix2Str, 10);

  const mask1 = prefix1 === 0 ? 0 : (0xffffffff << (32 - prefix1)) >>> 0;
  const mask2 = prefix2 === 0 ? 0 : (0xffffffff << (32 - prefix2)) >>> 0;

  const net1 = (ipToInt(ip1) & mask1) >>> 0;
  const net2 = (ipToInt(ip2) & mask2) >>> 0;

  // Overlap if one network's address falls within the other
  return (net1 & mask2) === net2 || (net2 & mask1) === net1;
}

export function getUsableIps(cidr: string): string[] {
  const { network, prefix, broadcast } = parseCidr(cidr);

  const networkInt = ipToInt(network);
  const broadcastInt = ipToInt(broadcast);
  const gatewayInt = networkInt + 1; // .1 is gateway, skip it

  const ips: string[] = [];
  // Start from .2 (skip network .0 and gateway .1), end before broadcast
  for (let i = networkInt + 2; i < broadcastInt; i++) {
    ips.push(intToIp(i >>> 0));
  }

  // For prefix <= 30, this is fine. For /32 or /31, return empty.
  if (prefix >= 31) {
    return [];
  }

  // Remove the gateway from usable pool (already skipped above)
  return ips.filter((ip) => ip !== intToIp(gatewayInt >>> 0));
}

export function calculateIpUsage(cidr: string, allocatedCount: number): IpUsage {
  const { totalUsable } = parseCidr(cidr);
  return {
    total: totalUsable,
    allocated: allocatedCount,
    available: Math.max(0, totalUsable - allocatedCount),
  };
}

// ─── Class (DB-backed) ────────────────────────────────────────────────────────

export class IpamService {
  async allocateNextIp(
    networkId: string,
    cidr: string,
    resourceType: string,
    resourceId?: string,
  ): Promise<string> {
    const allocatedIps = await listAllocatedIps(networkId);
    const allocatedSet = new Set(allocatedIps);

    const usable = getUsableIps(cidr);
    const nextIp = usable.find((ip) => !allocatedSet.has(ip));

    if (!nextIp) {
      throw new Error(`No available IP addresses in network ${cidr}`);
    }

    await allocateIp({
      networkId,
      ipAddress: nextIp,
      resourceType: resourceType as 'gateway' | 'paas_service' | 'replica' | 'reserved',
      resourceId,
    });

    return nextIp;
  }

  async releaseIp(networkId: string, ipAddress: string): Promise<void> {
    await releaseIp(networkId, ipAddress);
  }

  async releaseResourceIps(resourceId: string): Promise<void> {
    await releaseResourceIps(resourceId);
  }
}

export const ipamService = new IpamService();
