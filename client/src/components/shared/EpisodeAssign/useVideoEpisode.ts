import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import type { EpisodeAssignment, VideoEpisode } from '../../../types/titleShows';
import { serverErrorMessage } from '../../../utils/requestError';
import { toReorganizeRequired } from '../Reorganize/reorganizeErrors';

const LOAD_FAILED_MESSAGE = 'Failed to load the episode';
const SAVE_FAILED_MESSAGE = 'Failed to save the episode';
const NOT_SIGNED_IN_MESSAGE = 'Not signed in';

export interface UseVideoEpisodeResult {
  data: VideoEpisode | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  /**
   * Assign the episode, mark "Not an episode" or return to automatic
   * classification. Throws a ReorganizeRequiredError when the downloaded file
   * has to move, else an Error with the server's message.
   */
  assign: (assignment: EpisodeAssignment) => Promise<void>;
}

/** A video's title show episode (GET/PUT /api/videos/:youtubeId/episode). Sends nothing without a video. */
export function useVideoEpisode(youtubeId: string | null, token: string | null): UseVideoEpisodeResult {
  const [data, setData] = useState<VideoEpisode | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only the newest request may set the state.
  const requestSeq = useRef(0);
  const url = youtubeId ? `/api/videos/${encodeURIComponent(youtubeId)}/episode` : null;

  const refetch = useCallback(async () => {
    if (!url || !token) return;
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const response = await axios.get<VideoEpisode>(url, { headers: { 'x-access-token': token } });
      if (seq === requestSeq.current) setData(response.data);
    } catch (err: unknown) {
      if (seq === requestSeq.current) setError(serverErrorMessage(err, LOAD_FAILED_MESSAGE));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [url, token]);

  // Another video (or none) forgets the previous one's answer at once.
  useEffect(() => {
    setData(null);
    setError(null);
    setLoading(false);
    void refetch();
    return () => {
      requestSeq.current += 1;
    };
  }, [refetch]);

  const assign = useCallback(async (assignment: EpisodeAssignment) => {
    if (!url || !token) throw new Error(NOT_SIGNED_IN_MESSAGE);
    const seq = ++requestSeq.current;
    try {
      const response = await axios.put<VideoEpisode>(url, assignment, { headers: { 'x-access-token': token } });
      if (seq === requestSeq.current) setData(response.data);
    } catch (err: unknown) {
      throw toReorganizeRequired(err) ?? new Error(serverErrorMessage(err, SAVE_FAILED_MESSAGE));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [url, token]);

  return { data, loading, error, refetch, assign };
}

export default useVideoEpisode;
