import type { OperationLog, OperationType } from '@cloud-manager/shared';
import { queryOne, queryMany, execute } from '../pool.js';

// ─── DB Row Type ──────────────────────────────────────────────────────────────

interface DbOperationLog {
  id: string;
  service_id: string;
  operation_type: OperationType;
  state: OperationLog['state'];
  steps_completed: string[];
  compensations: string[];
  started_at: string;
  completed_at: string | null;
}

// ─── Mapper ───────────────────────────────────────────────────────────────────

function toOperationLog(row: DbOperationLog): OperationLog {
  return {
    id: row.id,
    serviceId: row.service_id,
    operationType: row.operation_type,
    state: row.state,
    stepsCompleted: row.steps_completed ?? [],
    startedAt: row.started_at,
    completedAt: row.completed_at ?? null,
  };
}

// ─── Queries ──────────────────────────────────────────────────────────────────

export async function createOperation(data: {
  id: string;
  serviceId: string;
  operationType: OperationType;
}): Promise<OperationLog> {
  const row = await queryOne<DbOperationLog>(
    `INSERT INTO operation_logs (id, service_id, operation_type)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [data.id, data.serviceId, data.operationType],
  );

  if (!row) {
    throw new Error('Failed to create operation: no row returned');
  }

  return toOperationLog(row);
}

export async function addCompletedStep(operationId: string, step: string): Promise<void> {
  await execute(
    `UPDATE operation_logs
     SET steps_completed = steps_completed || $2::jsonb
     WHERE id = $1`,
    [operationId, JSON.stringify(step)],
  );
}

export async function registerCompensation(operationId: string, compensation: string): Promise<void> {
  await execute(
    `UPDATE operation_logs
     SET compensations = compensations || $2::jsonb
     WHERE id = $1`,
    [operationId, JSON.stringify(compensation)],
  );
}

export async function completeOperation(operationId: string): Promise<void> {
  await execute(
    `UPDATE operation_logs
     SET state = 'completed', completed_at = NOW()
     WHERE id = $1`,
    [operationId],
  );
}

export async function failOperation(operationId: string): Promise<void> {
  await execute(
    `UPDATE operation_logs
     SET state = 'failed', completed_at = NOW()
     WHERE id = $1`,
    [operationId],
  );
}

export async function markRolledBack(operationId: string): Promise<void> {
  await execute(
    `UPDATE operation_logs
     SET state = 'rolled_back', completed_at = NOW()
     WHERE id = $1`,
    [operationId],
  );
}

export async function getInProgressOperations(): Promise<OperationLog[]> {
  const rows = await queryMany<DbOperationLog>(
    `SELECT * FROM operation_logs WHERE state = 'in_progress' ORDER BY started_at ASC`,
  );

  return rows.map(toOperationLog);
}
