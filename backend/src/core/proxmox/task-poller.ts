import type { ProxmoxClient } from './client.js';

interface TaskStatus {
  status: 'running' | 'stopped';
  exitstatus?: string;
  log?: Array<{ n: number; t: string }>;
}

export interface TaskResult {
  upid: string;
  exitstatus: string;
  log: string[];
}

export interface TaskPollerOptions {
  pollIntervalMs?: number;
  maxPollIntervalMs?: number;
  timeoutMs?: number;
}

const DEFAULT_OPTIONS: Required<TaskPollerOptions> = {
  pollIntervalMs: 500,
  maxPollIntervalMs: 5_000,
  timeoutMs: 300_000, // 5 minutes
};

export async function waitForTask(
  client: ProxmoxClient,
  node: string,
  upid: string,
  options: TaskPollerOptions = {},
): Promise<TaskResult> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const deadline = Date.now() + opts.timeoutMs;
  let interval = opts.pollIntervalMs;

  const encodedUpid = encodeURIComponent(upid);

  while (Date.now() < deadline) {
    const status = await client.get<TaskStatus>(
      `/nodes/${node}/tasks/${encodedUpid}/status`,
    );

    if (status.status === 'stopped') {
      const logEntries = await client.get<Array<{ n: number; t: string }>>(
        `/nodes/${node}/tasks/${encodedUpid}/log`,
        { limit: 1000 },
      ).catch(() => []);

      return {
        upid,
        exitstatus: status.exitstatus ?? 'unknown',
        log: logEntries.map((e) => e.t),
      };
    }

    await sleep(interval);
    // Exponential backoff capped at maxPollIntervalMs
    interval = Math.min(interval * 1.5, opts.maxPollIntervalMs);
  }

  throw new Error(`Task ${upid} timed out after ${opts.timeoutMs}ms`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
