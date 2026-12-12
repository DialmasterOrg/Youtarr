import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import axios from 'axios';
import type { ReorganizeProgressMessage, ReorganizeRun, WatchRestoreProgress } from '../../../../types/reorganize';
import { useSocketEvents } from '../../../../hooks/useSocketEvents';
import { serverErrorMessage } from '../../../../utils/requestError';
import { REORGANIZE_PROGRESS_MESSAGE } from './useReorganizeProgress';

// A running move reports at most once a second; its run is read again at most this often.
export const RUN_REFETCH_MIN_MS = 2000;
// While a watch state restore shown on screen still waits, it is read again this often: no message announces a restore.
export const WATCH_RESTORE_REFRESH_MS = 30000;
const LOAD_FAILED_MESSAGE = 'Failed to load the move';
const RETRY_FAILED_MESSAGE = 'Failed to retry the move';
const PROGRESS_TYPES = [REORGANIZE_PROGRESS_MESSAGE] as const;

/** A server line not yet "restored": waiting for a scan, or the server still lists the videos at their old place. */
export function hasWaitingRestore(watchState: WatchRestoreProgress[] | undefined): boolean {
  return (watchState ?? []).some((entry) => entry.held > 0 && entry.pending > 0);
}

/**
 * Reads again every WATCH_RESTORE_REFRESH_MS while `waiting`; one timer, cleared when nothing waits and on unmount.
 * A tick while a read of the same hook is still out sends nothing.
 */
export function useWatchRestoreRefresh(waiting: boolean, inFlight: MutableRefObject<number>, read: () => unknown): void {
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(() => {
      if (inFlight.current === 0) read();
    }, WATCH_RESTORE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [waiting, inFlight, read]);
}

export interface UseReorganizeRunOptions {
  /** The caller shows the run's watch state lines, so a restore still waiting is read again */
  refreshWatchRestores?: boolean;
}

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
 * and one reload at its final status). With `refreshWatchRestores`, a finished
 * run whose watch state restore still waits is read again every 30 seconds.
 */
export function useReorganizeRun(
  token: string | null,
  runId: number | null,
  { refreshWatchRestores = false }: UseReorganizeRunOptions = {}
): UseReorganizeRunResult {
  const [run, setRun] = useState<ReorganizeRun | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const requestSeq = useRef(0);
  const lastFetchAt = useRef(0);
  const inFlight = useRef(0);

  const fetchRun = useCallback(async (): Promise<ReorganizeRun | null> => {
    if (!token || runId === null) return null;
    const seq = ++requestSeq.current;
    lastFetchAt.current = Date.now();
    inFlight.current += 1;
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
      inFlight.current -= 1;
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

  // The result shows the watch state lines only once the run has ended. While a library edit is To do, Check again
  // stays the read that sees it turn Done, since only that transition sends the server's scan (useScanAfterRunCheck).
  const restoreWaiting = refreshWatchRestores && run !== null && run.id === runId && run.status !== 'running'
    && hasWaitingRestore(run.watchState) && !(run.libraryEdits ?? []).some((edit) => edit.state === 'todo');
  useWatchRestoreRefresh(restoreWaiting, inFlight, fetchRun);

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
