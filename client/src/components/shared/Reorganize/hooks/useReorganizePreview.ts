import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import type { ReorganizeChange, ReorganizePreview } from '../../../../types/reorganize';
import { serverErrorMessage } from '../../../../utils/requestError';

// A preview held up by something that ends on its own (a download, a task,
// another move) is computed again until nothing blocks it, so the move can
// start without reopening the dialog.
export const BLOCKED_RECHECK_MS = 5000;
const PREVIEW_FAILED_MESSAGE = 'Failed to preview the move';
// A refusal of the change itself (the state changed, as when another tab's
// move created the folder): rechecking again cannot help.
const REFUSAL_STATUSES = new Set([400, 404]);

const statusOf = (err: unknown): number | undefined => (err as { response?: { status?: number } } | null)?.response?.status;

export interface UseReorganizePreviewOptions {
  enabled: boolean;
  /** Keep the last preview on screen while a changed change is read again (a refusal still clears it) */
  keepWhileReloading?: boolean;
}

export interface UseReorganizePreviewResult {
  preview: ReorganizePreview | null;
  /** The preview answers the change asked for now (a kept one may answer an earlier change) */
  current: boolean;
  loading: boolean;
  error: string | null;
  /** The HTTP status of the failure, when it had one */
  errorStatus: number | null;
  refetch: () => Promise<void>;
}

/** What a change would move, without moving anything. */
export function useReorganizePreview(
  token: string | null,
  change: ReorganizeChange | null,
  { enabled, keepWhileReloading = false }: UseReorganizePreviewOptions
): UseReorganizePreviewResult {
  // The preview with the change it answers, so a kept one never passes for the answer to a newer change.
  const [answer, setAnswer] = useState<{ key: string; preview: ReorganizePreview } | null>(null);
  const [loading, setLoading] = useState(false);
  // Kept with its change too: a refusal of an earlier change is never reported for the change asked for now.
  const [failure, setFailure] = useState<{ key: string; message: string; status: number | null } | null>(null);
  // Only the newest request may set state.
  const requestSeq = useRef(0);
  const changeKey = change ? JSON.stringify(change) : null;
  const active = Boolean(enabled && token && changeKey);

  const fetchPreview = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!active || !changeKey) return;
    const seq = ++requestSeq.current;
    if (!quiet) {
      setLoading(true);
      setFailure(null);
    }
    try {
      const response = await axios.post<ReorganizePreview>(
        '/api/tv/reorganize/preview',
        { change: JSON.parse(changeKey) as ReorganizeChange },
        { headers: { 'x-access-token': token } }
      );
      if (seq === requestSeq.current) setAnswer({ key: changeKey, preview: response.data });
    } catch (err: unknown) {
      // A failed recheck keeps the preview on screen; a refused one replaces it, which ends the rechecks.
      const status = statusOf(err) ?? null;
      const refused = REFUSAL_STATUSES.has(status ?? 0);
      if (seq === requestSeq.current && (!quiet || refused)) {
        setAnswer(null);
        setFailure({ key: changeKey, message: serverErrorMessage(err, PREVIEW_FAILED_MESSAGE), status });
      }
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [active, changeKey, token]);

  // Read through a ref, so turning it on or off never reads the preview again.
  const keep = useRef(keepWhileReloading);
  keep.current = keepWhileReloading;
  useEffect(() => {
    if (!keep.current || !active) setAnswer(null);
    setFailure(null);
    fetchPreview();
    return () => {
      requestSeq.current += 1;
    };
  }, [fetchPreview, active]);

  const preview = answer?.preview ?? null;
  const blocked = Boolean(active && preview?.blocked);
  // Each recheck arms the next once it has settled, so a failed recheck does not end the polling.
  const [recheckTick, setRecheckTick] = useState(0);
  useEffect(() => {
    if (!blocked) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchPreview({ quiet: true }).finally(() => {
        if (!cancelled) setRecheckTick((tick) => tick + 1);
      });
    }, BLOCKED_RECHECK_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [recheckTick, blocked, fetchPreview]);

  const refetch = useCallback(() => fetchPreview(), [fetchPreview]);

  const currentFailure = failure !== null && failure.key === changeKey ? failure : null;
  return {
    preview,
    current: answer !== null && answer.key === changeKey,
    loading,
    error: currentFailure?.message ?? null,
    errorStatus: currentFailure?.status ?? null,
    refetch,
  };
}

export default useReorganizePreview;
