import { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import type { EpisodeOverride, TitleShowDraft, TitleShowPreview } from '../../../types/titleShows';
import { describeRequestError, serverErrorMessage } from '../../../utils/requestError';

/** The editor previews once the drafts stop changing for this long. */
export const PREVIEW_DEBOUNCE_MS = 600;

const PREVIEW_FAILED_MESSAGE = 'Failed to preview the shows';
const NO_OVERRIDES: EpisodeOverride[] = [];

export interface UseTitleShowPreviewResult {
  preview: TitleShowPreview | null;
  loading: boolean;
  /** The server's refusal of the drafts (a bad pattern, a taken folder) */
  error: string | null;
  /** The preview shown is for the drafts as they are now */
  current: boolean;
}

/**
 * The live preview of draft title shows (POST /api/channels/:channelId/tv/preview):
 * the channel's whole set of shows after the edit, classified against every
 * known video of the channel.
 */
export function useTitleShowPreview(
  channelId: string | undefined,
  token: string | null,
  shows: TitleShowDraft[],
  {
    enabled = true, overrides = NO_OVERRIDES, suggestionTitles = false,
  }: { enabled?: boolean; overrides?: EpisodeOverride[]; suggestionTitles?: boolean } = {}
): UseTitleShowPreviewResult {
  const [preview, setPreview] = useState<TitleShowPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewedBody, setPreviewedBody] = useState<string | null>(null);
  const requestSeq = useRef(0);
  // The drafts as a value, so a new array with the same content asks nothing. The ask for every unmatched
  // title (series suggestions) is part of it, so an answer without them is not current for an ask with them.
  const body = useMemo(
    () => JSON.stringify(suggestionTitles ? { shows, overrides, suggestionTitles } : { shows, overrides }),
    [shows, overrides, suggestionTitles],
  );

  useEffect(() => {
    if (!enabled || !token || !channelId) {
      // A request still in flight must not land, and the next show edited
      // must not start from this one's preview.
      requestSeq.current += 1;
      setPreview(null);
      setError(null);
      setLoading(false);
      setPreviewedBody(null);
      return undefined;
    }
    const seq = ++requestSeq.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await axios.post<TitleShowPreview>(
          `/api/channels/${encodeURIComponent(channelId)}/tv/preview`,
          JSON.parse(body),
          { headers: { 'x-access-token': token } }
        );
        if (seq !== requestSeq.current) return;
        setPreview(response.data);
        setPreviewedBody(body);
        setError(null);
      } catch (err: unknown) {
        if (seq !== requestSeq.current) return;
        // A refusal of the drafts is the user's to fix; anything else is logged.
        const { status } = describeRequestError(err);
        if (status === undefined || status >= 500) console.error('Failed to preview the shows:', describeRequestError(err));
        setError(serverErrorMessage(err, PREVIEW_FAILED_MESSAGE));
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [body, channelId, token, enabled]);

  return { preview, loading, error, current: previewedBody === body && !loading };
}

export default useTitleShowPreview;
