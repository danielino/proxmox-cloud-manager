import type { RollbackReport, RollbackStep } from '@cloud-manager/shared';

type CompensatingAction = () => Promise<void>;

export interface RollbackEntry {
  description: string;
  action: CompensatingAction;
}

export class RollbackTracker {
  private readonly steps: RollbackEntry[] = [];

  register(description: string, action: CompensatingAction): void {
    this.steps.push({ description, action });
  }

  async rollback(): Promise<RollbackReport> {
    const results: RollbackStep[] = [];

    // Execute in LIFO order
    const reversed = [...this.steps].reverse();

    for (const entry of reversed) {
      try {
        await entry.action();
        results.push({ description: entry.description, status: 'rolled_back' });
      } catch (err) {
        results.push({ description: entry.description, status: 'rollback_failed', error: err });
      }
    }

    return {
      steps: results,
      allSucceeded: results.every((r) => r.status === 'rolled_back'),
    };
  }

  get size(): number {
    return this.steps.length;
  }
}
