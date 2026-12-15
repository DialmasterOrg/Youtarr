import { useCallback, useState } from 'react';
import type { ReorganizeProgressMessage } from '../../../../types/reorganize';
import { useSocketEvents } from '../../../../hooks/useSocketEvents';

export const REORGANIZE_PROGRESS_MESSAGE = 'reorganizeProgress';
const PROGRESS_TYPES = [REORGANIZE_PROGRESS_MESSAGE] as const;

/**
 * The latest reorganizeProgress message, or null; sends no request. A running
 * move is forgotten after a reconnect: its end may have been missed, and a
 * move still running reports again within 5 seconds.
 */
export function useReorganizeProgress(): ReorganizeProgressMessage | null {
  const [message, setMessage] = useState<ReorganizeProgressMessage | null>(null);
  const onMessage = useCallback((payload: ReorganizeProgressMessage) => setMessage(payload), []);
  const onRestored = useCallback(() => {
    setMessage((current) => (current && current.status === 'running' ? null : current));
  }, []);
  useSocketEvents<ReorganizeProgressMessage>(PROGRESS_TYPES, onMessage, onRestored);
  return message;
}

export default useReorganizeProgress;
