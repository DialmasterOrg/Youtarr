import { useCallback, useRef, useState } from 'react';
import axios from 'axios';
import type { ReorganizeChange } from '../../../../types/reorganize';
import { serverErrorMessage } from '../../../../utils/requestError';

const START_FAILED_MESSAGE = 'Failed to start the move';
const ALREADY_STARTING_MESSAGE = 'The move is already starting.';

export interface UseStartReorganizeResult {
  /** Resolves once the move started (a channel's new folder is saved by then); rejects with the server's text */
  start: (change: ReorganizeChange) => Promise<{ runId: number }>;
  starting: boolean;
  error: string | null;
}

/** Starts a move (POST /api/tv/reorganize). */
export function useStartReorganize(token: string | null): UseStartReorganizeResult {
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A ref, not state, so a double click cannot start two moves.
  const inFlight = useRef(false);

  const start = useCallback(async (change: ReorganizeChange): Promise<{ runId: number }> => {
    if (inFlight.current) throw new Error(ALREADY_STARTING_MESSAGE);
    inFlight.current = true;
    setStarting(true);
    setError(null);
    try {
      const response = await axios.post<{ runId: number }>('/api/tv/reorganize', { change }, { headers: { 'x-access-token': token } });
      return { runId: response.data.runId };
    } catch (err: unknown) {
      const message = serverErrorMessage(err, START_FAILED_MESSAGE);
      setError(message);
      throw new Error(message);
    } finally {
      inFlight.current = false;
      setStarting(false);
    }
  }, [token]);

  return { start, starting, error };
}

export default useStartReorganize;
