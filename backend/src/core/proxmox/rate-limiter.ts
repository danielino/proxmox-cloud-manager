import PQueue from 'p-queue';

export type ProxmoxOperationTier =
  | 'reads'
  | 'lifecycle'
  | 'creation'
  | 'migration'
  | 'backup'
  | 'sdn_apply';

// Tiered concurrency per research.md
const CONCURRENCY: Record<ProxmoxOperationTier, number> = {
  reads: 10,
  lifecycle: 5,
  creation: 3,
  migration: 2,
  backup: 1,
  sdn_apply: 1,
};

const queues = new Map<ProxmoxOperationTier, PQueue>(
  (Object.entries(CONCURRENCY) as [ProxmoxOperationTier, number][]).map(
    ([tier, concurrency]) => [tier, new PQueue({ concurrency })],
  ),
);

export function enqueue<T>(
  tier: ProxmoxOperationTier,
  fn: () => Promise<T>,
): Promise<T> {
  const queue = queues.get(tier)!;
  return queue.add(fn) as Promise<T>;
}

export function getQueueStats(): Record<ProxmoxOperationTier, { pending: number; size: number }> {
  const stats = {} as Record<ProxmoxOperationTier, { pending: number; size: number }>;
  for (const [tier, queue] of queues.entries()) {
    stats[tier] = { pending: queue.pending, size: queue.size };
  }
  return stats;
}
