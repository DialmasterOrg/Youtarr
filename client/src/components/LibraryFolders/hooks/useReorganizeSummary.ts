import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import type { ReorganizeProgressMessage, ReorganizeRun, WatchRestoreProgress } from '../../../types/reorganize';
import { LIBRARY_FOLDERS_UPDATED_EVENT } from '../../../hooks/useLibraryFolders';
import { useSocketEvents } from '../../../hooks/useSocketEvents';
import { serverErrorMessage } from '../../../utils/requestError';
import { REORGANIZE_PROGRESS_MESSAGE } from '../../shared/Reorganize';
import { hasWaitingRestore, useWatchRestoreRefresh } from '../../shared/Reorganize/hooks/useReorganizeRun';

const SUMMARY_FAILED_MESSAGE = 'Failed to load the move summary';
const PROGRESS_TYPES = [REORGANIZE_PROGRESS_MESSAGE] as const;

/** GET /api/tv/reorganize/summary (its runs carry neither watchState nor libraryEdits). */
export interface ReorganizeSummary {
  activeRun: ReorganizeRun | null;
  lastMainFolderRun: ReorganizeRun | null;
  /** Per server, the restores of every move that still has one pending */
  watchState: WatchRestoreProgress[];
}

/**
 * The move state the Library folders page shows: loaded when the page mounts,
 * again when its folders change and when a move reaches a final status, and
 * every 30 seconds while a watch state restore it shows still waits.
 */
export function useReorganizeSummary(token: string | null) {
  const [summary, setSummary] = useState<ReorganizeSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only the latest request answers: a final message and a folder change can overlap.
  const requestSeq = useRef(0);
  const inFlight = useRef(0);

  const fetchSummary = useCallback(async () => {
    if (!token) return;
    const seq = ++requestSeq.current;
    inFlight.current += 1;
    setLoading(true);
    try {
      const response = await axios.get<Partial<ReorganizeSummary> | null>('/api/tv/reorganize/summary', {
        headers: { 'x-access-token': token },
      });
      if (seq !== requestSeq.current) return;
      const data = response.data;
      setSummary({
        activeRun: data?.activeRun ?? null,
        lastMainFolderRun: data?.lastMainFolderRun ?? null,
        watchState: Array.isArray(data?.watchState) ? data.watchState : [],
      });
      setError(null);
    } catch (err: unknown) {
      if (seq === requestSeq.current) setError(serverErrorMessage(err, SUMMARY_FAILED_MESSAGE));
    } finally {
      inFlight.current -= 1;
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchSummary();
    return () => { requestSeq.current += 1; };
  }, [fetchSummary]);

  useEffect(() => {
    const handler = () => { fetchSummary(); };
    window.addEventListener(LIBRARY_FOLDERS_UPDATED_EVENT, handler);
    return () => window.removeEventListener(LIBRARY_FOLDERS_UPDATED_EVENT, handler);
  }, [fetchSummary]);

  const onMessage = useCallback((message: ReorganizeProgressMessage) => {
    if (message.status !== 'running') fetchSummary();
  }, [fetchSummary]);
  // A final message sent while the connection was down is not replayed.
  const onRestored = useCallback(() => { fetchSummary(); }, [fetchSummary]);
  useSocketEvents<ReorganizeProgressMessage>(PROGRESS_TYPES, onMessage, onRestored);

  // The page header shows the restores still waiting; no message announces a restore.
  useWatchRestoreRefresh(hasWaitingRestore(summary?.watchState), inFlight, fetchSummary);

  return { summary, loading, error, refetch: fetchSummary };
}

export default useReorganizeSummary;
