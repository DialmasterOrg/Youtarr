import { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { ChannelTvState, LibraryLayout } from '../../../types/tvShows';
import type { ReorganizeProgressMessage } from '../../../types/reorganize';
import { SUBFOLDERS_UPDATED_EVENT } from '../../../hooks/useSubfolders';
import { serverErrorMessage } from '../../../utils/requestError';
import { useReorganizeProgress } from '../../shared/Reorganize/hooks/useReorganizeProgress';
import { toReorganizeRequired } from '../../shared/Reorganize/reorganizeErrors';

// While a move covering the channel runs, its state is read again at most this often.
export const PROGRESS_REFETCH_MIN_MS = 2000;

// A channel's own move, or a main folder move, which covers every channel.
const coversChannel = (message: ReorganizeProgressMessage, channelId: string): boolean =>
  message.kind === 'mainFolder' || message.scope === channelId;

export interface ChannelLayoutSwitchResult {
  settings: { sub_folder: string | null };
  tv: ChannelTvState;
}

export interface UseChannelTvResult {
  tv: ChannelTvState | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  /**
   * Switch the channel between Videos and TV; throws with the server's refusal message, or with a
   * ReorganizeRequiredError carrying the change to review when the switch moves downloaded videos
   */
  switchLayout: (layout: LibraryLayout, folder?: string) => Promise<ChannelLayoutSwitchResult>;
}

/** A channel's TV layout state (GET/PUT /api/channels/:channelId/tv). */
export function useChannelTv(channelId: string | undefined, token: string | null, enabled = true): UseChannelTvResult {
  const [tv, setTv] = useState<ChannelTvState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Another channel: nothing of the last one's state stays on screen (an ordinary reload keeps it).
  // Reset while rendering, so the TV Show tab never shows the last channel's layout for a render.
  const [shownChannelId, setShownChannelId] = useState(channelId);
  if (shownChannelId !== channelId) {
    setShownChannelId(channelId);
    setTv(null);
    setError(null);
    setLoading(false);
  }

  // Only the newest request may set state: a refetch started before a layout
  // switch (a folder change fires one) must not overwrite its result.
  const requestSeq = useRef(0);
  const lastFetchAt = useRef(0);

  const fetchTv = useCallback(async () => {
    if (!token || !channelId || !enabled) return;
    const seq = ++requestSeq.current;
    lastFetchAt.current = Date.now();
    setLoading(true);
    setError(null);
    try {
      const response = await axios.get<ChannelTvState>(`/api/channels/${encodeURIComponent(channelId)}/tv`, {
        headers: { 'x-access-token': token },
      });
      if (seq === requestSeq.current) setTv(response.data);
    } catch (err: unknown) {
      if (seq === requestSeq.current) setError(serverErrorMessage(err, 'Failed to load the channel\'s TV settings'));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [channelId, token, enabled]);

  const switchLayout = useCallback(async (layout: LibraryLayout, folder?: string) => {
    if (!token || !channelId) throw new Error('Not signed in');
    const seq = ++requestSeq.current;
    setLoading(false);
    try {
      const response = await axios.put<ChannelLayoutSwitchResult>(
        `/api/channels/${encodeURIComponent(channelId)}/tv/layout`,
        folder === undefined ? { layout } : { layout, folder },
        { headers: { 'x-access-token': token } }
      );
      if (seq === requestSeq.current) setTv(response.data.tv);
      return response.data;
    } catch (err: unknown) {
      throw toReorganizeRequired(err) ?? new Error(serverErrorMessage(err, 'Failed to switch the channel\'s layout'));
    }
  }, [channelId, token]);

  useEffect(() => {
    fetchTv();
  }, [fetchTv]);

  // A late answer for the previous channel is dropped, even when the new one sends no request.
  useEffect(() => () => { requestSeq.current += 1; }, [channelId]);

  // A folder change can change the layout of the channels in it.
  useEffect(() => {
    const handler = () => { fetchTv(); };
    window.addEventListener(SUBFOLDERS_UPDATED_EVENT, handler);
    return () => window.removeEventListener(SUBFOLDERS_UPDATED_EVENT, handler);
  }, [fetchTv]);

  // A move covering the channel changes whether it can switch, and its end
  // changes the channel's folder. Each message is acted on once, so enabling
  // the hook later does not replay one it already saw.
  const progress = useReorganizeProgress();
  const handledProgress = useRef<ReorganizeProgressMessage | null>(null);
  useEffect(() => {
    if (!progress || progress === handledProgress.current) return;
    handledProgress.current = progress;
    if (!channelId || !coversChannel(progress, channelId)) return;
    if (progress.status === 'running' && Date.now() - lastFetchAt.current < PROGRESS_REFETCH_MIN_MS) return;
    fetchTv();
  }, [progress, channelId, fetchTv]);

  return { tv, loading, error, refetch: fetchTv, switchLayout };
}

export default useChannelTv;
