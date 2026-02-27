import { queryOne } from '../../db/pool.js';

const VNI_MIN = 10000;
const VNI_MAX = 16000000;

export class VniAllocator {
  async allocate(): Promise<number> {
    const row = await queryOne<{ next_vni: string }>(
      `SELECT COALESCE(MAX(vni), $1 - 1) + 1 AS next_vni
       FROM virtual_networks
       WHERE vni >= $1 AND vni <= $2`,
      [VNI_MIN, VNI_MAX],
    );

    const nextVni = row ? parseInt(row.next_vni, 10) : VNI_MIN;

    if (nextVni > VNI_MAX) {
      throw new Error('VNI range exhausted');
    }

    return nextVni;
  }
}

export const vniAllocator = new VniAllocator();
