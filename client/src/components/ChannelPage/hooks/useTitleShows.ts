import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import type { ChannelTitleShows, TitleShowDraft } from '../../../types/titleShows';
import type { ReorganizeProgressMessage } from '../../../types/reorganize';
import { describeRequestError, serverErrorMessage } from '../../../utils/requestError';
import { useReorganizeProgress } from '../../shared/Reorganize/hooks/useReorganizeProgress';
import { toReorganizeRequired } from '../../shared/Reorganize/reorganizeErrors';

const CONFLICT_STATUS = 409;
const LOAD_FAILED_MESSAGE = 'Failed to load the channel\'s shows';

/** A show's folder is taken; the server suggests another name, or a removed show to restore. */
export class ShowFolderTakenError extends Error {
  readonly suggestion: string | null;
  readonly retiredShowId: number | null;

  constructor(message: string, suggestion: string | null, retiredShowId: number | null) {
    super(message);
    this.name = 'ShowFolderTakenError';
    this.suggestion = suggestion;
    this.retiredShowId = retiredShowId;
  }
}

interface FolderRefusal {
  suggestion?: unknown;
  retiredShowId?: unknown;
}

// A refusal (4xx) is the server's answer to the user; anything else is logged, never the error itself.
function logUnexpected(what: string, err: unknown): void {
  const summary = describeRequestError(err);
  if (summary.status === undefined || summary.status >= 500) console.error(`${what}:`, summary);
}

function toChangeError(err: unknown, fallback: string): Error {
  const reorganize = toReorganizeRequired(err);
  if (reorganize) return reorganize;
  const response = (err as { response?: { status?: unknown; data?: unknown } } | null)?.response;
  const body = response?.data as FolderRefusal | null | undefined;
  if (response?.status === CONFLICT_STATUS && body && typeof body.suggestion === 'string') {
    return new ShowFolderTakenError(
      serverErrorMessage(err, fallback),
      body.suggestion,
      Number.isInteger(body.retiredShowId) ? body.retiredShowId as number : null
    );
  }
  logUnexpected(fallback, err);
  return new Error(serverErrorMessage(err, fallback));
}

export interface UseTitleShowsResult {
  data: ChannelTitleShows | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  /**
   * The changes below throw a ReorganizeRequiredError when downloaded videos
   * would move, a ShowFolderTakenError for a taken folder, else an Error
   * with the server's message.
   */
  createShow: (draft: TitleShowDraft) => Promise<void>;
  updateShow: (showId: number, draft: TitleShowDraft) => Promise<void>;
  retireShow: (showId: number) => Promise<void>;
  restoreShow: (showId: number) => Promise<void>;
  reorderShows: (showIds: number[]) => Promise<void>;
  setShowOnly: (enabled: boolean) => Promise<void>;
  /** "Use this copy instead" for a duplicate */
  takeDuplicateCopy: (youtubeId: string) => Promise<void>;
  /** Classify the channel's titles again (after a classification error) */
  recheck: () => Promise<void>;
}

/** A channel's title shows (GET/POST/PUT/DELETE /api/channels/:channelId/tv/shows...). Sends nothing unless enabled. */
export function useTitleShows(channelId: string | undefined, token: string | null, enabled = true): UseTitleShowsResult {
  const [data, setData] = useState<ChannelTitleShows | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Another channel, or disabled: nothing of the shows before stays on screen (an ordinary reload keeps them).
  // Reset while rendering, so the channel page never shows the last channel's shows for a render.
  const scope = enabled && channelId ? channelId : null;
  const [shownScope, setShownScope] = useState(scope);
  if (shownScope !== scope) {
    setShownScope(scope);
    setData(null);
    setError(null);
    setLoading(false);
  }

  // Only the newest reload, and the newest change, may set the state. A change answers with the shows
  // after it, so a reload sent before that change started is dropped; one sent while it was in flight
  // may land, and the change's own answer lands after it.
  const loadSeq = useRef(0);
  const changeSeq = useRef(0);

  const base = channelId ? `/api/channels/${encodeURIComponent(channelId)}/tv` : '';
  const headers = useCallback(() => ({ headers: { 'x-access-token': token || '' } }), [token]);

  const refetch = useCallback(async () => {
    if (!token || !channelId || !enabled) return;
    const seq = ++loadSeq.current;
    const changesAtSend = changeSeq.current;
    setLoading(true);
    setError(null);
    try {
      const response = await axios.get<ChannelTitleShows>(`${base}/shows`, headers());
      if (seq === loadSeq.current && changesAtSend === changeSeq.current) setData(response.data);
    } catch (err: unknown) {
      if (seq !== loadSeq.current) return;
      logUnexpected(LOAD_FAILED_MESSAGE, err);
      setError(serverErrorMessage(err, LOAD_FAILED_MESSAGE));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [base, channelId, token, enabled, headers]);

  useEffect(() => {
    void refetch();
    return () => {
      loadSeq.current += 1;
      changeSeq.current += 1;
    };
  }, [refetch]);

  // A move of this channel (a show change, or a switch between Videos and TV show) changes its shows:
  // read them at a run's first message (a show change is saved before its run starts) and at each final
  // one. Each message is acted on once, so enabling the hook later does not replay one it already saw.
  const progress = useReorganizeProgress();
  const handledProgress = useRef<ReorganizeProgressMessage | null>(null);
  const seenRuns = useRef(new Set<number>());
  useEffect(() => {
    if (!progress || progress === handledProgress.current) return;
    handledProgress.current = progress;
    if (!channelId || progress.scope !== channelId) return;
    const firstOfRun = !seenRuns.current.has(progress.runId);
    seenRuns.current.add(progress.runId);
    if (progress.status === 'running' && !firstOfRun) return;
    void refetch();
  }, [progress, channelId, refetch]);

  // Every change answers with the channel's shows after it.
  const change = useCallback(async (request: () => Promise<{ data: ChannelTitleShows }>, fallback: string) => {
    const seq = ++changeSeq.current;
    try {
      const response = await request();
      if (seq === changeSeq.current) setData(response.data);
    } catch (err: unknown) {
      throw toChangeError(err, fallback);
    }
  }, []);

  const createShow = useCallback((draft: TitleShowDraft) => change(
    () => axios.post<ChannelTitleShows>(`${base}/shows`, draft, headers()), 'Failed to add the show'
  ), [base, change, headers]);

  const updateShow = useCallback((showId: number, draft: TitleShowDraft) => change(
    () => axios.put<ChannelTitleShows>(`${base}/shows/${showId}`, draft, headers()), 'Failed to save the show'
  ), [base, change, headers]);

  const retireShow = useCallback((showId: number) => change(
    () => axios.delete<ChannelTitleShows>(`${base}/shows/${showId}`, headers()), 'Failed to remove the show'
  ), [base, change, headers]);

  const restoreShow = useCallback((showId: number) => change(
    () => axios.post<ChannelTitleShows>(`${base}/shows/${showId}/restore`, {}, headers()), 'Failed to restore the show'
  ), [base, change, headers]);

  const reorderShows = useCallback((showIds: number[]) => change(
    () => axios.put<ChannelTitleShows>(`${base}/shows/order`, { showIds }, headers()), 'Failed to reorder the shows'
  ), [base, change, headers]);

  const takeDuplicateCopy = useCallback((youtubeId: string) => change(
    () => axios.post<ChannelTitleShows>(`${base}/conflicts/${encodeURIComponent(youtubeId)}/use-copy`, {}, headers()),
    'Failed to use the copy'
  ), [base, change, headers]);

  const recheck = useCallback(() => change(
    () => axios.post<ChannelTitleShows>(`${base}/recheck`, {}, headers()), 'Failed to check the titles'
  ), [base, change, headers]);

  const setShowOnly = useCallback(async (value: boolean) => {
    try {
      const response = await axios.put<{ showOnlyDownloads: boolean }>(`${base}/show-only`, { enabled: value }, headers());
      setData((current) => (current ? { ...current, showOnlyDownloads: response.data.showOnlyDownloads } : current));
    } catch (err: unknown) {
      logUnexpected('Failed to save the switch', err);
      throw new Error(serverErrorMessage(err, 'Failed to save the switch'));
    }
  }, [base, headers]);

  return {
    data, loading, error, refetch, createShow, updateShow, retireShow, restoreShow, reorderShows, setShowOnly, takeDuplicateCopy, recheck,
  };
}

export default useTitleShows;
