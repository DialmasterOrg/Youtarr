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
}

export interface UseReorganizePreviewResult {
  preview: ReorganizePreview | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

/** What a change would move, without moving anything. */
export function useReorganizePreview(
  token: string | null,
  change: ReorganizeChange | null,
  { enabled }: UseReorganizePreviewOptions
): UseReorganizePreviewResult {
  const [preview, setPreview] = useState<ReorganizePreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only the newest request may set state.
  const requestSeq = useRef(0);
  const changeKey = change ? JSON.stringify(change) : null;
  const active = Boolean(enabled && token && changeKey);

  const fetchPreview = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!active || !changeKey) return;
    const seq = ++requestSeq.current;
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    try {
      const response = await axios.post<ReorganizePreview>(
        '/api/tv/reorganize/preview',
        { change: JSON.parse(changeKey) as ReorganizeChange },
        { headers: { 'x-access-token': token } }
      );
      if (seq === requestSeq.current) setPreview(response.data);
    } catch (err: unknown) {
      // A failed recheck keeps the preview on screen; a refused one replaces it, which ends the rechecks.
      const refused = REFUSAL_STATUSES.has(statusOf(err) ?? 0);
      if (seq === requestSeq.current && (!quiet || refused)) {
        setPreview(null);
        setError(serverErrorMessage(err, PREVIEW_FAILED_MESSAGE));
      }
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [active, changeKey, token]);

  useEffect(() => {
    setPreview(null);
    setError(null);
    fetchPreview();
    return () => {
      requestSeq.current += 1;
    };
  }, [fetchPreview]);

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

  return { preview, loading, error, refetch };
}

export default useReorganizePreview;
