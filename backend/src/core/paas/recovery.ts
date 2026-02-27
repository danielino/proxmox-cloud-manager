import { getInProgressOperations, failOperation } from '../../db/queries/operations.js';
import { getService, updateServiceState } from '../../db/queries/services.js';

/**
 * On startup, recover any operations that were left in_progress due to a
 * crash or ungraceful shutdown. We mark them as failed and put affected
 * services into 'error' state so operators can investigate and retry.
 */
export async function recoverInProgressOperations(): Promise<void> {
  const operations = await getInProgressOperations();

  if (operations.length === 0) {
    return;
  }

  console.warn(
    `[paas:recovery] Found ${operations.length} in-progress operation(s) from previous run. Marking as failed.`,
  );

  for (const op of operations) {
    console.warn(
      `[paas:recovery] Failing operation ${op.id} (type=${op.operationType}, service=${op.serviceId})`,
    );

    try {
      await failOperation(op.id);
    } catch (err) {
      console.error(`[paas:recovery] Failed to mark operation ${op.id} as failed:`, err);
    }

    // Update service state to 'error' if it was left in a transient state
    try {
      const service = await getService(op.serviceId).catch(() => null);
      if (service && (service.state === 'provisioning' || service.state === 'scaling')) {
        await updateServiceState(op.serviceId, 'error', { operationId: null });
        console.warn(
          `[paas:recovery] Service ${op.serviceId} moved to 'error' state (was '${service.state}')`,
        );
      }
    } catch (err) {
      console.error(
        `[paas:recovery] Failed to update service state for operation ${op.id}:`,
        err,
      );
    }
  }
}
