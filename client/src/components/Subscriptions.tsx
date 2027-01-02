import React, { useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Alert,
  Button,
  CardHeader,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  Divider,
  Grid,
  LinearProgress,
  List,
  Menu,
  MenuItem,
  Popover,
  Tooltip,
  Typography,
  ListItemText,
  Grow,
  IconButton,
} from './ui';
import {
  HelpOutline as HelpOutlineIcon,
  SortByAlpha as SortByAlphaIcon,
  ArrowUpward as ArrowUpwardIcon,
  ArrowDownward as ArrowDownwardIcon,
  TableChart as TableChartIcon,
  ViewList as ViewListIcon,
  Save as SaveIcon,
  Search as SearchIcon,
  MoreVert as MoreVertIcon,
} from '../lib/icons';
import { Undo2 as UndoIcon, FolderOpen as FolderSpecialIcon } from 'lucide-react';
import { MOBILE_NAV_SAFE_GAP } from './layout/navLayoutConstants';
import useMediaQuery from '../hooks/useMediaQuery';
import { useNavigate, useLocation } from 'react-router-dom';
import WebSocketContext from '../contexts/WebSocketContext';
import { useConfig } from '../hooks/useConfig';
import { useDebouncedCallback } from '../hooks/useDebouncedCallback';
import { useInfiniteScrollTrigger } from '../hooks/useInfiniteScrollTrigger';
import { useSocketEvents } from '../hooks/useSocketEvents';
import { Channel } from '../types/Channel';
import { useChannelList } from './Subscriptions/hooks/useChannelList';
import { ChannelLookupResult, useChannelMutations } from './Subscriptions/hooks/useChannelMutations';
import ChannelCard from './Subscriptions/components/ChannelCard';
import ChannelListRow, {
  CHANNEL_LIST_DESKTOP_TEMPLATE,
  CHANNEL_LIST_DESKTOP_TEMPLATE_WITH_TYPE,
} from './Subscriptions/components/ChannelListRow';
import { LibraryLayout } from '../types/tvShows';
import {
  channelMatchesFilter,
  isExplicitChannelReference,
  DEFAULT_SUBFOLDER_KEY,
  normalizeSubFolderKey,
  formatSubFolderLabel,
} from '../utils/channelHelpers';
import ConfirmDialog from './shared/ConfirmDialog';
import HelpDialog from './Subscriptions/HelpDialog';
import PlaylistHelpDialog from './Subscriptions/PlaylistHelpDialog';
import PendingSaveBanner from './Subscriptions/components/PendingSaveBanner';
import {
  INFINITE_SCROLL_FETCH_SIZE,
  VideoListPaginationBar,
  useListPageSize,
  type PageSize,
} from './shared/VideoList';
import ActiveImportBanner from './Subscriptions/components/ActiveImportBanner';
import SubscriptionsFilter, { SubscriptionsFilterValue } from './Subscriptions/components/SubscriptionsFilter';
import SubscriptionAddBar from './Subscriptions/components/SubscriptionAddBar';
import AddPlaylistDialog from './Subscriptions/components/AddPlaylistDialog';
import AddChannelSettingsDialog from './Subscriptions/components/AddChannelSettingsDialog';
import { NewChannelSettings, PendingChannel } from './Subscriptions/newChannelSettings';
import PlaylistListBlock from './Subscriptions/components/PlaylistListBlock';
import LoadMoreFailed from './shared/LoadMoreFailed';
import DownloadPercentInfo from './Subscriptions/components/DownloadPercentInfo';
import { useActiveImport } from '../hooks/useActiveImport';
import { usePlaylistList } from '../hooks/usePlaylistList';
import { usePlaylistMutations } from '../hooks/usePlaylistMutations';
import { Playlist } from '../types/playlist';

type ViewMode = 'list' | 'grid';
type SortOrder = 'asc' | 'desc';

const AUTO_DOWNLOADS_COLUMN_LABEL = 'Auto downloads';
const TYPE_COLUMN_LABEL = 'Type';
const LAYOUT_FILTER_OPTIONS: Array<{ value: LibraryLayout; label: string }> = [
  { value: 'tv', label: 'TV shows only' },
  { value: 'videos', label: 'Videos only' },
];
const CHANNEL_SEARCH_DEBOUNCE_MS = 300;
const CHANNEL_LIST_MESSAGE_TYPES = ['channelsUpdated'];
const CHANNEL_REFRESH_DEBOUNCE_MS = 1000;

interface SubscriptionsProps {
  token: string | null;
}

const Subscriptions: React.FC<SubscriptionsProps> = ({ token }) => {
  const websocketContext = useContext(WebSocketContext);
  if (!websocketContext) {
    throw new Error('WebSocketContext not found');
  }

  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useMediaQuery('(max-width: 767px)');
  const { config } = useConfig(token);
  const useInfiniteScroll = config.channelVideosHotLoad ?? false;
  const globalPreferredResolution = config.preferredResolution || '1080';
  const { activeImport } = useActiveImport(token);

  const [newSubscriptionUrl, setNewSubscriptionUrl] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [selectedSubFolder, setSelectedSubFolder] = useState<string | null>(null);
  // One single-select with the folder filter: setting either clears the other.
  const [selectedLayout, setSelectedLayout] = useState<LibraryLayout | null>(null);
  const [typeFilter, setTypeFilter] = useState<SubscriptionsFilterValue>(() => {
    const navState = location.state as { tab?: unknown } | null;
    return navState?.tab === 'playlists' ? 'playlists' : 'channels';
  });
  const [addPlaylistOpen, setAddPlaylistOpen] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [page, setPage] = useState(1);
  // The add bar's text, applied to the channel list once typing pauses.
  const [channelSearch, setChannelSearch] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [channelToDelete, setChannelToDelete] = useState<Channel | null>(null);
  const [playlistDeleteConfirmOpen, setPlaylistDeleteConfirmOpen] = useState(false);
  const [playlistToDelete, setPlaylistToDelete] = useState<Playlist | null>(null);
  const [dialogMessage, setDialogMessage] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [helpDialogOpen, setHelpDialogOpen] = useState(false);
  const [playlistHelpDialogOpen, setPlaylistHelpDialogOpen] = useState(false);
  const [regexPopoverAnchor, setRegexPopoverAnchor] = useState<{ el: HTMLElement; regex: string } | null>(null);
  const [folderMenuAnchor, setFolderMenuAnchor] = useState<null | HTMLElement>(null);
  const [mobileActionsAnchorEl, setMobileActionsAnchorEl] = useState<null | HTMLElement>(null);
  const [channelSettingsDialog, setChannelSettingsDialog] = useState<{
    channel: PendingChannel;
    mode: 'add' | 'edit';
  } | null>(null);

  const [pageSize, setPageSize] = useListPageSize('youtarr.channelManager.pageSize');
  const effectivePageSize = useInfiniteScroll ? INFINITE_SCROLL_FETCH_SIZE : pageSize;

  const handlePageSizeChange = useCallback((newSize: PageSize) => {
    setPageSize(newSize);
    setPage(1);
  }, [setPageSize]);

  // Senior State Architect: Memoize params to kill identity-based re-fetch loops
  const channelListParams = useMemo(() => ({
    token,
    page,
    pageSize: effectivePageSize,
    searchTerm: channelSearch,
    sortOrder,
    subFolder: selectedSubFolder || undefined,
    layout: selectedLayout || undefined,
    append: useInfiniteScroll,
  }), [token, page, effectivePageSize, channelSearch, sortOrder, selectedSubFolder, selectedLayout, useInfiniteScroll]);

  const {
    channels: serverChannels,
    total,
    totalPages,
    loading,
    error,
    refetch,
    subFolders: apiSubFolders,
    // The Type column and filter exist only while a TV show folder does.
    hasTvFolders,
  } = useChannelList(channelListParams);

  const {
    playlists,
    total: playlistTotal,
    loading: playlistsLoading,
    refetch: refetchPlaylists,
  } = usePlaylistList({ token, page: 1, pageSize: 100 });

  const { unsubscribe: unsubscribePlaylist } = usePlaylistMutations({ token });

  const {
    pendingAdditions,
    deletedChannels,
    isAddingChannel,
    isSaving,
    lookupChannel,
    addPendingChannel,
    updatePendingChannel,
    queueChannelForDeletion,
    undoChanges,
    saveChanges,
    hasPendingChanges,
  } = useChannelMutations({
    token,
    onRefresh: refetch,
  });

  const deletedSet = useMemo(() => new Set(deletedChannels), [deletedChannels]);

  // Held while a lookup runs, so a URL being added (typed, or handed over from
  // Find Channels) does not empty the list behind the lookup.
  useEffect(() => {
    if (isAddingChannel) return;
    const next = typeFilter === 'channels' ? newSubscriptionUrl.trim() : '';
    if (!next) {
      setChannelSearch('');
      return;
    }
    const timer = setTimeout(() => setChannelSearch(next), CHANNEL_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [newSubscriptionUrl, typeFilter, isAddingChannel]);

  // Pending additions ignore the folder filter: an unsaved add (often seeded with
  // the global-default sentinel) would otherwise vanish and look like a no-op.
  const filteredPendingAdditions = useMemo(
    () =>
      pendingAdditions.filter(
        (channel) =>
          channelMatchesFilter(channel.uploader || '', channel.url, channelSearch)
      ),
    [pendingAdditions, channelSearch]
  );

  const visibleServerChannels = useMemo(
    () => serverChannels.filter((channel) => !deletedSet.has(channel.url)),
    [serverChannels, deletedSet]
  );

  const displayChannels = useMemo(
    () => [...filteredPendingAdditions, ...visibleServerChannels],
    [filteredPendingAdditions, visibleServerChannels]
  );

  const pendingAdditionSet = useMemo(
    () => new Set(pendingAdditions.map((channel) => channel.url)),
    [pendingAdditions]
  );
  const hasPendingAdditions = pendingAdditions.length > 0;

  const pageCount = Math.max(totalPages, 1);
  const hasNextPage = page < pageCount;

  const showDesktopListColumns = !isMobile && viewMode === 'list';
  const listColumnLabels = hasTvFolders
    ? ['Channel', TYPE_COLUMN_LABEL, 'Quality / Folder', AUTO_DOWNLOADS_COLUMN_LABEL, 'Filters']
    : ['Channel', 'Quality / Folder', AUTO_DOWNLOADS_COLUMN_LABEL, 'Filters'];
  const folderControlActive = Boolean(selectedSubFolder || selectedLayout);
  // An active type filter stays listed so it can be seen and turned off.
  const showTypeFilter = hasTvFolders || selectedLayout !== null;
  const availableFolderOptions = useMemo(() => {
    const folderSet = new Set<string>([DEFAULT_SUBFOLDER_KEY]);
    (apiSubFolders || []).forEach((folder) => folderSet.add(folder));
    pendingAdditions.forEach((channel) => folderSet.add(normalizeSubFolderKey(channel.sub_folder)));
    return Array.from(folderSet).sort((a, b) => {
      if (a === DEFAULT_SUBFOLDER_KEY) return -1;
      if (b === DEFAULT_SUBFOLDER_KEY) return 1;
      return a.localeCompare(b);
    });
  }, [apiSubFolders, pendingAdditions]);
  const selectedLayoutLabel = LAYOUT_FILTER_OPTIONS.find((option) => option.value === selectedLayout)?.label;
  const folderTooltip = selectedLayoutLabel
    ? `Filtering by ${selectedLayoutLabel}`
    : selectedSubFolder
      ? `Filtering by ${formatSubFolderLabel(selectedSubFolder)}`
      : 'Filter or group by folder';
  let listRowIndex = 0;

  useEffect(() => {
    setPage(1);
  }, [channelSearch, sortOrder, viewMode, isMobile, selectedSubFolder, selectedLayout]);

  useEffect(() => {
    if (page > pageCount) {
      setPage(pageCount);
    }
  }, [page, pageCount]);

  useEffect(() => {
    setPage(1);
  }, [useInfiniteScroll]);

  // A failed load leaves the page number on the page that failed, and loading
  // the one after it would skip its channels.
  const loadMoreRef = useInfiniteScrollTrigger({
    enabled: useInfiniteScroll && !error,
    loading,
    hasNextPage,
    onLoadNextPage: () => setPage((prev) => prev + 1),
  });

  // Adding channels sends a burst of updates; one reload covers a burst.
  const scheduleRefetch = useDebouncedCallback(() => {
    if (!hasPendingChanges) {
      refetch();
    }
  }, CHANNEL_REFRESH_DEBOUNCE_MS);
  useSocketEvents(CHANNEL_LIST_MESSAGE_TYPES, scheduleRefetch, scheduleRefetch);

  // Shows the lookup outcome: the settings dialog for a found channel (or the
  // pending entry it matches), otherwise a message. Returns false on failure.
  const showChannelLookupResult = useCallback((result: ChannelLookupResult) => {
    if (!result.success) {
      setDialogMessage(result.message || 'Failed to add channel');
      setDialogOpen(true);
      return false;
    }
    if (result.channel) {
      setChannelSettingsDialog({ channel: result.channel, mode: result.alreadyPending ? 'edit' : 'add' });
    } else if (result.message) {
      setDialogMessage(result.message);
      setDialogOpen(true);
    }
    return true;
  }, []);

  const handleAddChannel = async () => {
    if (!newSubscriptionUrl.trim()) return;
    const result = await lookupChannel(newSubscriptionUrl);
    if (showChannelLookupResult(result)) {
      setNewSubscriptionUrl('');
    }
  };

  const handleChannelSettingsConfirm = (settings: NewChannelSettings) => {
    if (!channelSettingsDialog) return;
    const { channel, mode } = channelSettingsDialog;
    if (mode === 'add') {
      addPendingChannel({ ...channel, ...settings });
    } else {
      updatePendingChannel(channel.url, settings);
    }
    setChannelSettingsDialog(null);
  };

  // Auto-add handoff from Find on YouTube / AddChannelDialog: consume the
  // navigation state once, prefill the add bar, and kick off the existing add flow.
  const autoAddConsumedRef = useRef(false);
  useEffect(() => {
    const navState = location.state as { addChannelUrl?: unknown } | null;
    const addChannelUrl = typeof navState?.addChannelUrl === 'string' ? navState.addChannelUrl : null;
    if (!addChannelUrl || autoAddConsumedRef.current) return;
    autoAddConsumedRef.current = true;
    // Clear history state so refresh/back does not re-trigger the add.
    navigate(location.pathname, { replace: true });
    setTypeFilter('channels');
    setNewSubscriptionUrl(addChannelUrl);
    lookupChannel(addChannelUrl).then((result) => {
      if (showChannelLookupResult(result)) {
        setNewSubscriptionUrl('');
      }
    });
  }, [location.state, location.pathname, navigate, lookupChannel, showChannelLookupResult]);

  const handleTypeFilterChange = (next: SubscriptionsFilterValue) => {
    setTypeFilter(next);
    setNewSubscriptionUrl('');
    // The channel toolbar popups are hidden in playlists view; close any left open.
    setFolderMenuAnchor(null);
    setMobileActionsAnchorEl(null);
  };

  const handleSaveChanges = async () => {
    const result = await saveChanges();
    if (result.message) {
      setDialogMessage(result.message);
      setDialogOpen(true);
    }
  };

  const handleDeleteClick = (channel: Channel) => {
    setChannelToDelete(channel);
    setDeleteConfirmOpen(true);
  };

  const handleDeleteConfirm = () => {
    if (channelToDelete) {
      queueChannelForDeletion(channelToDelete);
    }
    setChannelToDelete(null);
    setDeleteConfirmOpen(false);
  };

  const handlePlaylistDeleteClick = (playlist: Playlist) => {
    setPlaylistToDelete(playlist);
    setPlaylistDeleteConfirmOpen(true);
  };

  // Unlike channels, playlists have no staged add/remove batch, so removal
  // applies immediately on confirm.
  const handlePlaylistDeleteConfirm = async () => {
    const playlist = playlistToDelete;
    setPlaylistToDelete(null);
    setPlaylistDeleteConfirmOpen(false);
    if (!playlist) return;
    const removed = await unsubscribePlaylist(playlist.playlist_id);
    if (removed) {
      refetchPlaylists();
    } else {
      setDialogMessage('Failed to remove playlist. Please try again.');
      setDialogOpen(true);
    }
  };

  const handleRegexClick = useCallback((event: React.MouseEvent<HTMLElement>, regex: string) => {
    event.stopPropagation();
    setRegexPopoverAnchor({ el: event.currentTarget, regex });
  }, []);

  const handleRegexClose = () => {
    setRegexPopoverAnchor(null);
  };

  const handleFindOnYouTube = () => {
    navigate(`/subscriptions/find?q=${encodeURIComponent(channelSearch)}`);
  };

  const handleViewChange = (_: React.MouseEvent<HTMLElement>, next: ViewMode | null) => {
    if (next) {
      setViewMode(next);
    }
  };

  const handleSortToggle = () => {
    setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
  };

  const handleFolderMenuOpen = (event: React.MouseEvent<HTMLElement>) => {
    setFolderMenuAnchor(event.currentTarget);
  };

  const handleFolderMenuClose = () => {
    setFolderMenuAnchor(null);
  };

  const handleSubFolderSelect = (value: string | null) => {
    setSelectedSubFolder(value);
    setSelectedLayout(null);
    setFolderMenuAnchor(null);
  };

  const handleLayoutSelect = (value: LibraryLayout) => {
    setSelectedLayout(value);
    setSelectedSubFolder(null);
    setFolderMenuAnchor(null);
  };

  const handleMobileActionsOpen = (event: React.MouseEvent<HTMLElement>) => {
    setMobileActionsAnchorEl(event.currentTarget);
  };
  const handleMobileActionsClose = () => setMobileActionsAnchorEl(null);

  const handleOpenSubscriptions = () => {
    navigate('/subscriptions/imports');
  };

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', height: 'auto', minHeight: 0 }}>
        <CardHeader
          title="Channels & Playlists"
          action={
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {typeFilter === 'playlists' ? (
                <Tooltip title="Learn how playlists work" disableTouchListener>
                  <IconButton aria-label="Learn how playlists work" onClick={() => setPlaylistHelpDialogOpen(true)}>
                    <HelpOutlineIcon size={18} />
                  </IconButton>
                </Tooltip>
              ) : (
                <Tooltip title="Learn how channel downloads work" disableTouchListener>
                  <IconButton aria-label="Learn how channel downloads work" onClick={() => setHelpDialogOpen(true)}>
                    <HelpOutlineIcon size={18} />
                  </IconButton>
                </Tooltip>
              )}
            </div>
          }
          className="px-0 pt-0"
        />
        <Divider />
        <div
          style={{
            padding: '8px 0 0',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <ActiveImportBanner activeImport={activeImport} />

          {error && (
            <Alert severity="error" style={{ marginBottom: 16 }}>
              {error}
            </Alert>
          )}

          <SubscriptionAddBar
            mode={typeFilter}
            url={newSubscriptionUrl}
            onUrlChange={setNewSubscriptionUrl}
            onAddChannel={handleAddChannel}
            onAddPlaylist={() => setAddPlaylistOpen(true)}
            onImport={handleOpenSubscriptions}
            isAddingChannel={isAddingChannel}
          />

          <SubscriptionsFilter
            value={typeFilter}
            onChange={handleTypeFilterChange}
            counts={{ channels: total, playlists: playlistTotal }}
          />

          {/* ── Mobile toolbar: view toggle + filter + actions (channels only) ── */}
          {isMobile && typeFilter === 'channels' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              {/* Grid / List view toggle */}
              <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 'var(--radius-ui)', overflow: 'hidden', flexShrink: 0 }}>
                <Button
                  variant={viewMode === 'list' ? 'contained' : 'ghost'}
                  size="sm"
                  aria-label="List view"
                  style={{ borderRadius: 0, borderRight: '1px solid var(--border)', padding: '5px 10px' }}
                  onClick={() => handleViewChange(null as any, 'list')}
                >
                  <ViewListIcon size={18} />
                </Button>
                <Button
                  variant={viewMode === 'grid' ? 'contained' : 'ghost'}
                  size="sm"
                  aria-label="Grid view"
                  style={{ borderRadius: 0, padding: '5px 10px' }}
                  onClick={() => handleViewChange(null as any, 'grid')}
                >
                  <TableChartIcon size={18} />
                </Button>
              </div>

              <DownloadPercentInfo />

              {/* Actions button */}
              <Button
                variant="outlined"
                size="sm"
                endIcon={<MoreVertIcon size={16} />}
                onClick={handleMobileActionsOpen}
                className="intent-base"
                style={{ marginLeft: 'auto' }}
              >
                Actions
              </Button>

              {/* Mobile actions menu — opens upward above nav bar */}
              <Menu
                anchorEl={mobileActionsAnchorEl}
                open={Boolean(mobileActionsAnchorEl)}
                onClose={handleMobileActionsClose}
                anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
                transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              >
                <MenuItem onClick={() => { handleSortToggle(); handleMobileActionsClose(); }}>
                  <ListItemText
                    primary={sortOrder === 'asc' ? 'Sort Z → A' : 'Sort A → Z'}
                    secondary={sortOrder === 'asc' ? 'Currently A → Z' : 'Currently Z → A'}
                  />
                </MenuItem>
                {(availableFolderOptions.length > 1 || showTypeFilter) && [
                  <Divider key="folder-divider" style={{ margin: '4px 0' }} />,
                  <MenuItem key="folder-all" selected={!selectedSubFolder && !selectedLayout} onClick={() => { handleSubFolderSelect(null); handleMobileActionsClose(); }}>
                    <ListItemText primary="All folders" secondary="Show every channel" />
                  </MenuItem>,
                  ...availableFolderOptions.map((folder) => (
                    <MenuItem
                      key={folder}
                      selected={selectedSubFolder === folder}
                      onClick={() => { handleSubFolderSelect(folder); handleMobileActionsClose(); }}
                    >
                      <ListItemText primary={formatSubFolderLabel(folder)} />
                    </MenuItem>
                  )),
                ]}
                {showTypeFilter && [
                  <Divider key="type-divider" className="my-1">{TYPE_COLUMN_LABEL}</Divider>,
                  ...LAYOUT_FILTER_OPTIONS.map((option) => (
                    <MenuItem
                      key={`layout-${option.value}`}
                      selected={selectedLayout === option.value}
                      onClick={() => { handleLayoutSelect(option.value); handleMobileActionsClose(); }}
                    >
                      <ListItemText primary={option.label} />
                    </MenuItem>
                  )),
                ]}
              </Menu>
            </div>
          )}

          {/* ── Desktop toolbar (channels only) ── */}
          {!isMobile && typeFilter === 'channels' && (
          <div
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 4, overflow: 'hidden' }}>
                <button
                  type="button"
                  onClick={() => handleViewChange(null as any, 'list')}
                  aria-label="List view"
                  style={{ background: viewMode === 'list' ? 'var(--primary)' : 'transparent', color: viewMode === 'list' ? 'var(--primary-foreground)' : 'inherit', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', padding: '4px 8px' }}
                >
                  <ViewListIcon size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => handleViewChange(null as any, 'grid')}
                  aria-label="Grid view"
                  style={{ background: viewMode === 'grid' ? 'var(--primary)' : 'transparent', color: viewMode === 'grid' ? 'var(--primary-foreground)' : 'inherit', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', padding: '4px 8px' }}
                >
                  <TableChartIcon size={18} />
                </button>
              </div>

              <Tooltip title={`Sort alphabetically (${sortOrder === 'asc' ? 'A → Z' : 'Z → A'})`}>
                <button aria-label={`Sort alphabetically (${sortOrder === 'asc' ? 'A → Z' : 'Z → A'})`} className="icon-btn" type="button" onClick={handleSortToggle} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', padding: 4, borderRadius: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <SortByAlphaIcon size={18} />
                    {sortOrder === 'asc' ?
                      <ArrowUpwardIcon size={14} style={{ transform: 'scale(0.75,1)', marginLeft: -8 }} /> :
                      <ArrowDownwardIcon size={14} style={{ transform: 'scale(0.75,1)', marginLeft: -8 }} />}
                  </div>
                </button>
              </Tooltip>

              <Tooltip title={folderTooltip}>
                <button
                  aria-label={folderTooltip}
                  className={`icon-btn${folderControlActive ? ' icon-btn-primary' : ''}`}
                  type="button"
                  onClick={handleFolderMenuOpen}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: folderControlActive ? 'var(--primary)' : 'inherit', display: 'inline-flex', alignItems: 'center', padding: 4, borderRadius: 4 }}
                >
                  <FolderSpecialIcon size={18} />
                </button>
              </Tooltip>
            </div>

            <div className="flex items-center gap-1">
              <Typography variant="body2" color="text.secondary">
                {(folderControlActive || channelSearch) ? `Total matching channels: ${total}` : `Total channels: ${total}`}
              </Typography>
              {viewMode === 'grid' && <DownloadPercentInfo />}
            </div>
          </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {typeFilter === 'playlists' ? (
              <PlaylistListBlock
                playlists={playlists}
                total={playlistTotal}
                loading={playlistsLoading}
                onDelete={handlePlaylistDeleteClick}
              />
            ) : (
              <>
                <VideoListPaginationBar
                  placement="top"
                  hasContent={displayChannels.length > 0}
                  useInfiniteScroll={useInfiniteScroll}
                  page={page}
                  totalPages={pageCount}
                  onPageChange={setPage}
                  pageSize={pageSize}
                  onPageSizeChange={handlePageSizeChange}
                  isMobile={isMobile}
                />
                {loading && displayChannels.length > 0 && !useInfiniteScroll && (
                  <LinearProgress height={2} style={{ marginBottom: 4 }} />
                )}
                {loading && displayChannels.length === 0 ? (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', paddingTop: 24, paddingBottom: 24 }}>
                <CircularProgress />
              </div>
            ) : displayChannels.length === 0 && channelSearch ? (
              <div className="flex flex-col items-center gap-2 px-2 py-6 text-center">
                <Typography color="text.secondary" style={{ overflowWrap: 'anywhere' }}>
                  {`No channels match "${channelSearch}".`}
                </Typography>
                {isExplicitChannelReference(channelSearch) ? (
                  <Typography variant="body2" color="text.secondary">
                    Use the Channel button above to add it.
                  </Typography>
                ) : (
                  <Button variant="outlined" startIcon={<SearchIcon size={16} />} onClick={handleFindOnYouTube}>
                    Find on YouTube
                  </Button>
                )}
              </div>
            ) : displayChannels.length === 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: 24, paddingBottom: 24 }}>
                <Typography color="text.secondary">No channels found. Try adjusting your filter.</Typography>
              </div>
            ) : (
              <div style={{ paddingBottom: useInfiniteScroll ? 8 : 0 }}>
                {viewMode === 'list' ? (
                  <List disablePadding>
                    {showDesktopListColumns && (
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: hasTvFolders ? CHANNEL_LIST_DESKTOP_TEMPLATE_WITH_TYPE : CHANNEL_LIST_DESKTOP_TEMPLATE,
                          columnGap: 16,
                          padding: '4px 16px',
                          color: 'var(--muted-foreground)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.4px',
                          fontSize: '0.75rem',
                        }}
                      >
                        {listColumnLabels.map((label) => (
                          label === AUTO_DOWNLOADS_COLUMN_LABEL ? (
                            <div key={label} className="flex items-center gap-1">
                              <Typography variant="caption" style={{ fontWeight: 600 }}>
                                {label}
                              </Typography>
                              <DownloadPercentInfo />
                            </div>
                          ) : (
                            <Typography key={label} variant="caption" style={{ fontWeight: 600 }}>
                              {label}
                            </Typography>
                          )
                        ))}
                        <div />
                      </div>
                    )}
                    {displayChannels.map((channel) => {
                      const rowIndex = listRowIndex;
                      listRowIndex += 1;
                      return (
                        <ChannelListRow
                          key={channel.channel_id || channel.url}
                          channel={channel}
                          isMobile={isMobile}
                          globalPreferredResolution={globalPreferredResolution}
                          onDelete={() => handleDeleteClick(channel)}
                          onRegexClick={handleRegexClick}
                          isPendingAddition={pendingAdditionSet.has(channel.url)}
                          onEditPending={() => setChannelSettingsDialog({ channel, mode: 'edit' })}
                          rowIndex={rowIndex}
                          showTypeColumn={hasTvFolders}
                        />
                      );
                    })}
                  </List>
                ) : (
                  <Grid container spacing={2}>
                      {displayChannels.map((channel) => (
                        <Grid item xs={12} sm={6} md={4} key={channel.channel_id || channel.url}>
                          <ChannelCard
                            channel={channel}
                            isMobile={isMobile}
                            globalPreferredResolution={globalPreferredResolution}
                            onDelete={() => handleDeleteClick(channel)}
                            onRegexClick={handleRegexClick}
                            isPendingAddition={pendingAdditionSet.has(channel.url)}
                            onEditPending={() => setChannelSettingsDialog({ channel, mode: 'edit' })}
                          />
                        </Grid>
                      ))}
                    </Grid>
                )}
              </div>
            )}

                {useInfiniteScroll ? (
                  <>
                    <div
                      ref={loadMoreRef}
                      style={{
                        height: 24,
                        width: '100%',
                      }}
                    />
                    {loading && hasNextPage && (
                      <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 12 }}>
                        <CircularProgress size={20} />
                      </div>
                    )}
                    {error && displayChannels.length > 0 && (
                      <LoadMoreFailed message="Could not load channels." onRetry={() => void refetch()} />
                    )}
                  </>
                ) : (
                  <>
                    {loading && displayChannels.length > 0 && (
                      <LinearProgress height={2} style={{ marginTop: 4 }} />
                    )}
                    <VideoListPaginationBar
                      placement="bottom"
                      hasContent={displayChannels.length > 0}
                      useInfiniteScroll={useInfiniteScroll}
                      page={page}
                      totalPages={pageCount}
                      onPageChange={setPage}
                      pageSize={pageSize}
                      onPageSizeChange={handlePageSizeChange}
                      isMobile={isMobile}
                    />
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <Menu anchorEl={folderMenuAnchor} open={Boolean(folderMenuAnchor)} onClose={handleFolderMenuClose}>
        <MenuItem selected={!selectedSubFolder && !selectedLayout} onClick={() => handleSubFolderSelect(null)}>
          <ListItemText primary="All folders" secondary="Show every channel" />
        </MenuItem>
        <Divider style={{ margin: '4px 0' }} />
        {availableFolderOptions.length === 0 ? (
          <MenuItem disabled>
            <ListItemText primary="No folders available" />
          </MenuItem>
        ) : (
          availableFolderOptions.map((folder) => (
            <MenuItem
              key={folder}
              selected={selectedSubFolder === folder}
              onClick={() => handleSubFolderSelect(folder)}
            >
              <ListItemText primary={formatSubFolderLabel(folder)} />
            </MenuItem>
          ))
        )}
        {showTypeFilter && [
          <Divider key="type-divider" className="my-1">{TYPE_COLUMN_LABEL}</Divider>,
          ...LAYOUT_FILTER_OPTIONS.map((option) => (
            <MenuItem
              key={`layout-${option.value}`}
              selected={selectedLayout === option.value}
              onClick={() => handleLayoutSelect(option.value)}
            >
              <ListItemText primary={option.label} />
            </MenuItem>
          )),
        ]}
      </Menu>

      <Dialog open={dialogOpen} onClose={() => { setDialogOpen(false); setDialogMessage(null); }}>
        <DialogContent>
          <Typography>{dialogMessage || ''}</Typography>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setDialogOpen(false);
              setDialogMessage(null);
            }}
          >
            Close
          </Button>
        </DialogActions>
      </Dialog>

      <PendingSaveBanner show={hasPendingAdditions} />

      <Grow in={hasPendingChanges}>
        <div
          style={{
            position: 'fixed',
            bottom: isMobile ? `calc(var(--mobile-nav-total-offset, 0px) + ${MOBILE_NAV_SAFE_GAP}px)` : 72,
            right: isMobile ? 16 : 32,
            zIndex: 1401,
            pointerEvents: hasPendingChanges ? 'auto' : 'none',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
            <button
              type="button"
              onClick={undoChanges}
              disabled={isSaving}
              aria-label="Undo changes"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: isMobile ? '6px 16px' : '8px 20px', borderRadius: 28, background: 'var(--card)', border: '1px solid var(--border)', cursor: 'pointer', fontWeight: 600, color: 'var(--foreground)', boxShadow: 'var(--shadow-hard, 0 4px 12px rgba(0,0,0,0.2))' }}
            >
              <UndoIcon size={18} />
              Undo
            </button>
            <button
              type="button"
              onClick={handleSaveChanges}
              disabled={isSaving}
              aria-label="Save changes"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: isMobile ? '6px 16px' : '8px 20px', borderRadius: 28, background: 'var(--primary)', border: 'none', cursor: 'pointer', fontWeight: 600, color: 'var(--primary-foreground)', boxShadow: 'var(--shadow-hard, 0 4px 12px rgba(0,0,0,0.2))' }}
            >
              {isSaving ? <CircularProgress size={18} color="inherit" style={{ marginRight: 4 }} /> : <SaveIcon size={18} style={{ marginRight: 4 }} />}
              {isSaving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </Grow>

      <ConfirmDialog
        open={deleteConfirmOpen}
        tone="danger"
        title="Remove channel?"
        confirmLabel="Remove"
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={handleDeleteConfirm}
      >
        <Typography>
          Removing this channel will stop automatic downloads but won't delete existing videos or history.
        </Typography>
      </ConfirmDialog>

      <ConfirmDialog
        open={playlistDeleteConfirmOpen}
        tone="danger"
        title="Remove playlist?"
        confirmLabel="Remove"
        onCancel={() => setPlaylistDeleteConfirmOpen(false)}
        onConfirm={handlePlaylistDeleteConfirm}
      >
        <Typography>
          Removing this playlist will stop automatic downloads and hide it from your
          subscriptions. Existing videos, media server playlists, and .m3u files won't be
          deleted. Re-adding it later restores its previous settings.
        </Typography>
      </ConfirmDialog>

      <HelpDialog open={helpDialogOpen} onClose={() => setHelpDialogOpen(false)} isMobile={isMobile} />

      <PlaylistHelpDialog
        open={playlistHelpDialogOpen}
        onClose={() => setPlaylistHelpDialogOpen(false)}
        isMobile={isMobile}
      />

      <AddChannelSettingsDialog
        key={channelSettingsDialog ? `${channelSettingsDialog.mode}:${channelSettingsDialog.channel.url}` : 'closed'}
        open={Boolean(channelSettingsDialog)}
        channel={channelSettingsDialog?.channel ?? null}
        mode={channelSettingsDialog?.mode ?? 'add'}
        token={token}
        onConfirm={handleChannelSettingsConfirm}
        onClose={() => setChannelSettingsDialog(null)}
      />

      <AddPlaylistDialog
        open={addPlaylistOpen}
        token={token}
        initialUrl={newSubscriptionUrl}
        onSubscribed={() => setNewSubscriptionUrl('')}
        onClose={() => setAddPlaylistOpen(false)}
      />

      <Popover
        open={Boolean(regexPopoverAnchor)}
        anchorEl={regexPopoverAnchor?.el}
        onClose={handleRegexClose}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <div style={{ padding: 16, maxWidth: 400 }}>
          <Typography variant="subtitle2" style={{ marginBottom: 0 }}>
            Title Filter Regex
          </Typography>
          <Typography variant="caption" style={{ marginTop: 0, fontStyle: 'italic' }}>
            Filters videos downloaded for channel downloads.
          </Typography>
          <Typography
            variant="body2"
            style={{
              fontFamily: 'monospace',
              backgroundColor: 'var(--muted)',
              padding: 8,
              borderRadius: 4,
              wordBreak: 'break-all',
            }}
          >
            {regexPopoverAnchor?.regex}
          </Typography>
        </div>
      </Popover>
    </>
  );
};

export default Subscriptions;
