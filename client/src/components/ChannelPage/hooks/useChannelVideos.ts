import { useState, useEffect, useCallback, useRef } from 'react';
import { ChannelVideo } from '../../../types/ChannelVideo';
import { ChipFilterMode } from '../../shared/VideoList/types';

interface UseChannelVideosParams {
  channelId: string | undefined;
  page: number;
  pageSize: number;
  downloadedFilter: ChipFilterMode;
  searchQuery: string;
  sortBy: string;
  sortOrder: string;
  tabType: string | null;
  maxRating: string;
  token: string | null;
  append?: boolean;
  resetKey?: string;
  minDuration?: number | null;
  maxDuration?: number | null;
  dateFrom?: Date | null;
  dateTo?: Date | null;
  protectedFilter?: ChipFilterMode;
  missingFilter?: ChipFilterMode;
  deletedFilter?: ChipFilterMode;
  ignoredFilter?: ChipFilterMode;
  watchedFilter?: ChipFilterMode;
  // One of the channel's title shows: only its episodes are listed.
  showId?: number | null;
  onFirstLoad?: (channelId: string) => void;
}

interface UseChannelVideosResult {
  videos: ChannelVideo[];
  totalCount: number;
  oldestVideoDate: string | null;
  loading: boolean;
  error: Error | null;
  autoDownloadsEnabled: boolean;
  availableTabs: string[];
  // Set while the server is listing this tab from YouTube in the background
  // and the videos returned are the stored ones. Every response that reports
  // a refresh gives a new value, so a second refresh of the same view shows
  // as a change.
  refreshSeq: number | null;
  // Set once a response for this view waited for a YouTube listing: the
  // `finishedAt` of the result that listing left on fetch-status. The rows
  // on hand already include what that result counts as new.
  awaitedListingFinishedAt: string | null;
  // A new value each time the list is loaded again from its first row: a
  // first-page load, or the reload of every page of an infinite list. An
  // appended page leaves it alone.
  topLoadSeq: number | null;
  // The channel and tab the videos on hand were loaded for. After a tab
  // switch it still names the previous tab until the new tab's response.
  loadedView: string | null;
  refetch: () => Promise<void>;
}

export function useChannelVideos({
  channelId,
  page,
  pageSize,
  downloadedFilter,
  searchQuery,
  sortBy,
  sortOrder,
  tabType,
  maxRating,
  token,
  append = false,
  resetKey,
  minDuration,
  maxDuration,
  dateFrom,
  dateTo,
  protectedFilter,
  missingFilter,
  deletedFilter,
  ignoredFilter,
  watchedFilter,
  showId = null,
  onFirstLoad,
}: UseChannelVideosParams): UseChannelVideosResult {
  const [videos, setVideos] = useState<ChannelVideo[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [oldestVideoDate, setOldestVideoDate] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<Error | null>(null);
  const [autoDownloadsEnabled, setAutoDownloadsEnabled] = useState<boolean>(false);
  const [availableTabs, setAvailableTabs] = useState<string[]>([]);
  // The channel and tab the server said it is refreshing, so the signal never
  // carries over to another tab before that tab's own response arrives, and
  // the request that reported it.
  const [refresh, setRefresh] = useState<{ view: string; seq: number } | null>(null);
  // Kept across later responses: the listing's result is reported after
  // further pages of an infinite list may have loaded.
  const [awaitedListing, setAwaitedListing] = useState<{ view: string; finishedAt: string } | null>(null);
  const [topLoadSeq, setTopLoadSeq] = useState<number | null>(null);
  const [loadedView, setLoadedView] = useState<string | null>(null);
  const resetKeyRef = useRef<string | undefined>(resetKey);
  // Fire onFirstLoad once per channelId. Subsequent fetches (sort, page,
  // tab change) should not retrigger it.
  const firstLoadFiredFor = useRef<string | null>(null);
  const onFirstLoadRef = useRef(onFirstLoad);
  onFirstLoadRef.current = onFirstLoad;
  // Guards against out-of-order responses: a filter change while above page 1
  // fires a request for the old page and then the page-1 reset request, and
  // applying the stale old-page response after the reset would append it out
  // of order (e.g. page 3 directly after page 1).
  const latestRequestId = useRef(0);

  const fetchVideos = useCallback(async (reloadLoaded = false) => {
    if (!channelId || !token || !tabType) return;

    const requestId = ++latestRequestId.current;
    setLoading(true);
    setError(null);

    // An infinite list past its first page holds every page loaded so far.
    // Reloading only the current page would leave the earlier rows as they
    // were, so a reload asks for all of them at once and replaces the list.
    const reloadsAllPages = reloadLoaded && append && page > 1;
    const requestPage = reloadsAllPages ? 1 : page;
    const requestPageSize = reloadsAllPages ? page * pageSize : pageSize;

    try {
      const queryParams = new URLSearchParams({
        page: requestPage.toString(),
        pageSize: requestPageSize.toString(),
        searchQuery: searchQuery,
        sortBy: sortBy,
        sortOrder: sortOrder,
        tabType: tabType,
      });

      if (downloadedFilter && downloadedFilter !== 'off') {
        queryParams.set('downloadedFilter', downloadedFilter);
      }

      if (maxRating) {
        queryParams.set('maxRating', maxRating);
      }

      // Add optional filter params (convert duration from minutes to seconds)
      if (minDuration != null) {
        queryParams.append('minDuration', (minDuration * 60).toString());
      }
      if (maxDuration != null) {
        queryParams.append('maxDuration', (maxDuration * 60).toString());
      }
      if (dateFrom) {
        // dateFrom is a local-midnight Date for the picked day; send as a full ISO
        // timestamp so the server compares against publishedAt in the viewer's
        // timezone, not UTC (avoids off-by-one near midnight).
        queryParams.append('dateFrom', dateFrom.toISOString());
      }
      if (dateTo) {
        const endOfDay = new Date(dateTo);
        endOfDay.setHours(23, 59, 59, 999);
        queryParams.append('dateTo', endOfDay.toISOString());
      }
      if (protectedFilter && protectedFilter !== 'off') {
        queryParams.append('protectedFilter', protectedFilter);
      }
      if (missingFilter && missingFilter !== 'off') {
        queryParams.append('missingFilter', missingFilter);
      }
      if (deletedFilter && deletedFilter !== 'off') {
        queryParams.append('deletedFilter', deletedFilter);
      }
      if (ignoredFilter && ignoredFilter !== 'off') {
        queryParams.append('ignoredFilter', ignoredFilter);
      }
      if (watchedFilter && watchedFilter !== 'off') {
        queryParams.append('watchedFilter', watchedFilter);
      }
      if (showId !== null) {
        queryParams.append('showId', showId.toString());
      }

      const response = await fetch(`/getchannelvideos/${channelId}?${queryParams}`, {
        headers: {
          'x-access-token': token,
        },
      });

      if (!response.ok) {
        throw new Error(response.statusText);
      }

      const data = await response.json();

      if (requestId !== latestRequestId.current) {
        return;
      }

      const incomingVideos: ChannelVideo[] = data.videos || [];
      const isReset = resetKeyRef.current !== resetKey;
      if (isReset) {
        resetKeyRef.current = resetKey;
      }

      if (data.videos !== undefined) {
        if (!isReset && append && page > 1 && !reloadsAllPages) {
          setVideos((prev) => {
            const combined = [...prev, ...incomingVideos];
            const seen = new Set<string>();
            return combined.filter((video) => {
              if (seen.has(video.youtube_id)) return false;
              seen.add(video.youtube_id);
              return true;
            });
          });
        } else {
          setVideos(incomingVideos);
        }
      } else if (isReset) {
        setVideos([]);
      }
      if (requestPage === 1) {
        setTopLoadSeq(requestId);
      }
      setTotalCount(data.totalCount || 0);
      setLoadedView(`${channelId}:${tabType}`);
      setOldestVideoDate(data.oldestVideoDate || null);
      setAutoDownloadsEnabled(data.autoDownloadsEnabled || false);
      setAvailableTabs(data.availableTabs || []);
      setRefresh(data.refreshing === true ? { view: `${channelId}:${tabType}`, seq: requestId } : null);
      if (typeof data.listingFinishedAt === 'string') {
        setAwaitedListing({ view: `${channelId}:${tabType}`, finishedAt: data.listingFinishedAt });
      }
      // Server sets fetchError when the upstream YouTube fetch failed and
      // no cached fallback was available. Surface it as an error so the UI
      // distinguishes "fetch failed" from "filter matched nothing".
      if (data.fetchError) {
        setError(new Error('Failed to fetch channel videos'));
      } else if (data.freshFetchPerformed && firstLoadFiredFor.current !== channelId) {
        // Only latch on responses that actually ran yt-dlp - cache-only or
        // cached-fallback responses leave the door open for a later refetch
        // (tab change, expiry) to fire it.
        firstLoadFiredFor.current = channelId;
        onFirstLoadRef.current?.(channelId);
      }
    } catch (err) {
      if (requestId !== latestRequestId.current) {
        return;
      }
      console.error('Error fetching channel videos:', err);
      setError(err instanceof Error ? err : new Error('Unknown error'));
      setRefresh(null);
    } finally {
      if (requestId === latestRequestId.current) {
        setLoading(false);
      }
    }
  }, [channelId, page, pageSize, downloadedFilter, searchQuery, sortBy, sortOrder, tabType, maxRating, token, append, resetKey, minDuration, maxDuration, dateFrom, dateTo, protectedFilter, missingFilter, deletedFilter, ignoredFilter, watchedFilter, showId]);

  useEffect(() => {
    fetchVideos();
  }, [fetchVideos]);

  // Always the fetch of the current render. Load More and a delete call
  // refetch after a long wait, and one captured before it would reload the
  // pages loaded back then over a list that has since grown or moved on.
  const fetchVideosRef = useRef(fetchVideos);
  fetchVideosRef.current = fetchVideos;
  const refetch = useCallback(() => fetchVideosRef.current(true), []);

  return {
    videos,
    totalCount,
    oldestVideoDate,
    loading,
    error,
    autoDownloadsEnabled,
    availableTabs,
    refreshSeq: refresh !== null && refresh.view === `${channelId}:${tabType}` ? refresh.seq : null,
    awaitedListingFinishedAt:
      awaitedListing !== null && awaitedListing.view === `${channelId}:${tabType}`
        ? awaitedListing.finishedAt
        : null,
    topLoadSeq,
    loadedView,
    refetch,
  };
}
