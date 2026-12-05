import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import type { ReorganizeProgressMessage, ReorganizeRun } from '../../../../types/reorganize';
import { useSocketEvents } from '../../../../hooks/useSocketEvents';
import { serverErrorMessage } from '../../../../utils/requestError';
import { REORGANIZE_PROGRESS_MESSAGE } from './useReorganizeProgress';

// A running move reports at most once a second; its run is read again at most this often.
export const RUN_REFETCH_MIN_MS = 2000;
const LOAD_FAILED_MESSAGE = 'Failed to load the move';
const RETRY_FAILED_MESSAGE = 'Failed to retry the move';
const PROGRESS_TYPES = [REORGANIZE_PROGRESS_MESSAGE] as const;

export interface UseReorganizeRunResult {
  run: ReorganizeRun | null;
  loading: boolean;
  error: string | null;
  /** Resolves with the run read, or null when the read failed or a newer one overtook it */
  refetch: () => Promise<ReorganizeRun | null>;
  /** Runs the move again for what did not move; resolves the new run's id, rejects with the server's text */
  retry: () => Promise<number>;
  retrying: boolean;
}

/**
 * One move with its result: loaded when the id is set, kept current by its
 * progress messages (their counts at once, a reload at most every 2 seconds,
 * and one reload at its final status).
 */
export function useReorganizeRun(token: string | null, runId: number | null): UseReorganizeRunResult {
  const [run, setRun] = useState<ReorganizeRun | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const requestSeq = useRef(0);
  const lastFetchAt = useRef(0);

  const fetchRun = useCallback(async (): Promise<ReorganizeRun | null> => {
    if (!token || runId === null) return null;
    const seq = ++requestSeq.current;
    lastFetchAt.current = Date.now();
    setLoading(true);
    try {
      const response = await axios.get<ReorganizeRun>(`/api/tv/reorganize/runs/${runId}`, { headers: { 'x-access-token': token } });
      if (seq !== requestSeq.current) return null;
      setRun(response.data);
      setError(null);
      return response.data;
    } catch (err: unknown) {
      if (seq === requestSeq.current) setError(serverErrorMessage(err, LOAD_FAILED_MESSAGE));
      return null;
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [token, runId]);

  useEffect(() => {
    setRun(null);
    setError(null);
    fetchRun();
    return () => {
      requestSeq.current += 1;
    };
  }, [fetchRun]);

  const onMessage = useCallback((message: ReorganizeProgressMessage) => {
    if (runId === null || message.runId !== runId) return;
    // Every final message, unthrottled: the server sends it again once the scan results are stored.
    if (message.status !== 'running') {
      fetchRun();
      return;
    }
    setRun((current) => (current && current.id === message.runId
      ? { ...current, total: message.total, moved: message.moved, failed: message.failed }
      : current));
    if (Date.now() - lastFetchAt.current >= RUN_REFETCH_MIN_MS) fetchRun();
  }, [runId, fetchRun]);
  const onRestored = useCallback(() => { fetchRun(); }, [fetchRun]);
  useSocketEvents<ReorganizeProgressMessage>(PROGRESS_TYPES, onMessage, onRestored);

  // A retry can answer after the dialog that asked for it closed.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const retry = useCallback(async (): Promise<number> => {
    if (runId === null) throw new Error(RETRY_FAILED_MESSAGE);
    setRetrying(true);
    try {
      const response = await axios.post<{ runId: number }>(`/api/tv/reorganize/runs/${runId}/retry`, undefined, {
        headers: { 'x-access-token': token },
      });
      return response.data.runId;
    } catch (err: unknown) {
      throw new Error(serverErrorMessage(err, RETRY_FAILED_MESSAGE));
    } finally {
      if (mounted.current) setRetrying(false);
    }
  }, [token, runId]);

  return { run, loading, error, refetch: fetchRun, retry, retrying };
}

export default useReorganizeRun;
