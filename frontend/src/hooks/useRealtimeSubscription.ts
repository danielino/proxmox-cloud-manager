import { useEffect } from 'react';
import type { WSServerMessage } from '@cloud-manager/shared';
import { wsManager } from '@/lib/ws-manager';

interface UseRealtimeSubscriptionOptions {
  /** QueryClient keys to invalidate on any message for this topic */
  invalidateKeys?: ReadonlyArray<readonly unknown[]>;
  /** Custom handler for the message */
  onMessage?: (message: WSServerMessage) => void;
}

export function useRealtimeSubscription(
  topic: string | null | undefined,
  options: UseRealtimeSubscriptionOptions = {},
): void {
  const { invalidateKeys, onMessage } = options;

  useEffect(() => {
    if (!topic) return;

    const unsubscribe = wsManager.subscribe(topic, (message) => {
      if (invalidateKeys) {
        for (const key of invalidateKeys) {
          wsManager.invalidateQuery(key);
        }
      }
      onMessage?.(message);
    });

    return unsubscribe;
  }, [topic, invalidateKeys, onMessage]);
}
