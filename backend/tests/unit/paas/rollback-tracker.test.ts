import { describe, it, expect, vi } from 'vitest';
import { RollbackTracker } from '../../../src/core/paas/rollback-tracker.js';

describe('RollbackTracker', () => {
  it('executes steps in LIFO order', async () => {
    const order: number[] = [];
    const tracker = new RollbackTracker();

    tracker.register('step 1', async () => { order.push(1); });
    tracker.register('step 2', async () => { order.push(2); });
    tracker.register('step 3', async () => { order.push(3); });

    await tracker.rollback();

    expect(order).toEqual([3, 2, 1]);
  });

  it('returns allSucceeded=true when all steps pass', async () => {
    const tracker = new RollbackTracker();
    tracker.register('step 1', async () => {});
    tracker.register('step 2', async () => {});

    const report = await tracker.rollback();
    expect(report.allSucceeded).toBe(true);
    expect(report.steps).toHaveLength(2);
    expect(report.steps.every((s) => s.status === 'rolled_back')).toBe(true);
  });

  it('continues on step failure and marks allSucceeded=false', async () => {
    const tracker = new RollbackTracker();
    const step3 = vi.fn(async () => {});

    tracker.register('step 1', async () => {});
    tracker.register('step 2 (fail)', async () => { throw new Error('cleanup failed'); });
    tracker.register('step 3', step3);

    const report = await tracker.rollback();

    expect(report.allSucceeded).toBe(false);
    expect(step3).toHaveBeenCalled(); // continued despite step 2 failure
    expect(report.steps.find((s) => s.description === 'step 2 (fail)')?.status).toBe('rollback_failed');
  });

  it('returns empty report for empty tracker', async () => {
    const tracker = new RollbackTracker();
    const report = await tracker.rollback();
    expect(report.allSucceeded).toBe(true);
    expect(report.steps).toHaveLength(0);
  });

  it('tracks size correctly', () => {
    const tracker = new RollbackTracker();
    expect(tracker.size).toBe(0);
    tracker.register('step', async () => {});
    expect(tracker.size).toBe(1);
  });
});
