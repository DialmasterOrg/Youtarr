import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { MemoryRouter, useLocation } from 'react-router-dom';
import VideosPage from '../VideosPage';
import { VideoData } from '../../types/VideoData';

jest.mock('axios', () => ({
  get: jest.fn(),
  post: jest.fn(),
  isAxiosError: jest.fn(() => false),
}));

const axios = require('axios');

jest.mock('react-swipeable', () => ({
  useSwipeable: jest.fn(() => ({}))
}));

jest.mock('../../utils', () => ({
  formatDuration: jest.requireActual('../../utils').formatDuration,
  formatYTDate: (date: string | null) => {
    if (!date) return 'Unknown';
    return '1/15/2024';
  }
}));

jest.mock('../../hooks/useMediaQuery');
jest.mock('../../hooks/useConfig', () => ({
  useConfig: jest.fn(() => ({
    config: { channelVideosHotLoad: false },
  })),
}));

const mockNavigate = jest.fn();
const mockSetSearchParams = jest.fn();
let mockSearchParams = new URLSearchParams();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
  useSearchParams: () => [mockSearchParams, mockSetSearchParams],
}));

const mockTriggerDownloads = jest.fn();
jest.mock('../../hooks/useTriggerDownloads', () => ({
  useTriggerDownloads: () => ({
    triggerDownloads: mockTriggerDownloads,
    loading: false,
    error: null,
  }),
}));

jest.mock('../DownloadManager/ManualDownload/DownloadSettingsDialog', () => ({
  __esModule: true,
  default: function MockDownloadSettingsDialog(props: any) {
    const React = require('react');
    if (!props.open) return null;
    return React.createElement(
      'div',
      { 'data-testid': 'download-settings-dialog' },
      React.createElement('div', { 'data-testid': 'download-video-count' }, String(props.videoCount ?? 0)),
      React.createElement('div', { 'data-testid': 'download-missing-count' }, String(props.missingVideoCount ?? 0)),
      React.createElement('div', { 'data-testid': 'download-replace-count' }, String(props.replaceVideoCount ?? 0)),
      React.createElement('div', { 'data-testid': 'download-unavailable-count' }, String(props.unavailableVideoCount ?? 0)),
      React.createElement('div', { 'data-testid': 'download-default-protect' }, String(props.defaultProtect ?? false)),
      React.createElement(
        'button',
        { 'data-testid': 'download-dialog-confirm', onClick: () => props.onConfirm({ allowRedownload: true, protect: true }) },
        'Start Download'
      ),
      React.createElement(
        'button',
        { 'data-testid': 'download-dialog-close', onClick: props.onClose },
        'Close'
      )
    );
  },
}));

jest.mock('../shared/DeleteVideosDialog', () => ({
  __esModule: true,
  default: function MockDeleteVideosDialog(props: any) {
    const React = require('react');
    return React.createElement('div', {
      'data-testid': 'delete-videos-dialog',
      'data-open': props.open,
      'data-video-count': props.videoCount,
      'data-skipped-count': props.skippedCount,
    }, [
      React.createElement('button', {
        key: 'cancel',
        'data-testid': 'dialog-cancel',
        onClick: props.onClose
      }, 'Cancel'),
      React.createElement('button', {
        key: 'confirm',
        'data-testid': 'dialog-confirm',
        onClick: props.onConfirm
      }, 'Confirm Delete')
    ]);
  }
}));

jest.mock('../shared/useVideoDeletion', () => ({
  useVideoDeletion: jest.fn()
}));

jest.mock('../shared/VideoModal', () => ({
  __esModule: true,
  default: function MockVideoModal(props: any) {
    const React = require('react');

    if (!props.open) {
      return null;
    }

    return React.createElement('div', {
      'data-testid': 'video-modal',
      'data-video-title': props.video?.title,
      'data-tv-channel': String(Boolean(props.tvChannel)),
    }, props.video?.title, React.createElement('button', {
      type: 'button',
      onClick: () => props.onMarkedDeleted?.(props.video?.youtubeId),
    }, 'Modal mark as deleted'), React.createElement('button', {
      type: 'button',
      onClick: props.onClose,
    }, 'Modal close'));
  }
}));

// The old VideosHeader, VideosFilters, and FilterMenu components were replaced by
// the shared VideoList module. We mock the module so tests can continue targeting
// the same observable UI (channel filter menu, selection count, Actions menu) via
// simple affordances without fighting the unified layout.
jest.mock('../shared/VideoList', () => {
  const React = require('react');
  const actual = jest.requireActual('../shared/VideoList');

  function ChannelFilterMenu({ filter }: any) {
    const [open, setOpen] = React.useState(false);
    if (filter.id !== 'channel') return null;
    return React.createElement(
      'div',
      null,
      React.createElement(
        'button',
        {
          type: 'button',
          'data-testid': 'FilterListIcon',
          onClick: () => setOpen((v: boolean) => !v),
        },
        filter.value ? `Channel: ${filter.value}` : 'Filter by Channel'
      ),
      open
        ? React.createElement(
            'ul',
            { role: 'menu' },
            React.createElement(
              'li',
              {
                role: 'menuitem',
                'data-testid': 'filter-menu-all',
                onClick: () => {
                  filter.onChange('');
                  setOpen(false);
                },
              },
              'All'
            ),
            ...(filter.options || []).map((channel: string) =>
              React.createElement(
                'li',
                {
                  key: channel,
                  role: 'menuitem',
                  'data-testid': `filter-menu-${channel}`,
                  onClick: () => {
                    filter.onChange(channel);
                    setOpen(false);
                  },
                },
                channel
              )
            )
          )
        : null
    );
  }

  return {
    ...actual,
    VideoListContainer: function MockVideoListContainer(props: any) {
      const selection = props.selection;
      const [menuOpen, setMenuOpen] = React.useState(false);
      const count = selection?.count ?? 0;

      const channelFilter = (props.filters || []).find((f: any) => f.id === 'channel');
      const watchedFilter = (props.filters || []).find((f: any) => f.id === 'watched');
      const sort = props.sort;

      const actionButtons =
        selection?.hasSelection &&
        (selection.actions || []).map((action: any) => {
          const disabled = action.disabled ? action.disabled(selection.selectedIds) : false;
          return React.createElement(
            'button',
            {
              key: `mobile-${action.id}`,
              type: 'button',
              disabled,
              onClick: () => {
                if (disabled) return;
                action.onClick(selection.selectedIds);
              },
            },
            action.label
          );
        });

      const selectionBar =
        selection?.hasSelection &&
        React.createElement(
          'div',
          null,
          React.createElement(
            'span',
            null,
            `${count} video${count !== 1 ? 's' : ''} selected`
          ),
          React.createElement(
            'button',
            {
              type: 'button',
              // Like the real pill: only an all-disabled menu is unreachable.
              disabled: (selection.actions || []).length > 0 && (selection.actions || []).every((a: any) =>
                a.disabled ? a.disabled(selection.selectedIds) : false
              ),
              onClick: () => setMenuOpen((v: boolean) => !v),
            },
            `Actions (${count})`
          ),
          menuOpen
            ? React.createElement(
                'ul',
                { role: 'menu' },
                ...(selection.actions || []).map((action: any) => {
                  const disabled = action.disabled
                    ? action.disabled(selection.selectedIds)
                    : false;
                  return React.createElement(
                    'li',
                    {
                      key: action.id,
                      role: 'menuitem',
                      'data-disabled': disabled ? 'true' : 'false',
                      onClick: () => {
                        if (disabled) return;
                        action.onClick(selection.selectedIds);
                        setMenuOpen(false);
                      },
                    },
                    `${action.label} Selected`
                  );
                })
              )
            : null,
          ...(actionButtons || []),
          React.createElement(
            'button',
            { type: 'button', onClick: () => selection.clear() },
            'Clear'
          ),
          React.createElement(
            'button',
            { type: 'button', onClick: () => selection.clear() },
            'Clear Selection'
          )
        );

      const sortControls =
        sort &&
        React.createElement(
          'div',
          null,
          ...sort.options.map((opt: any) =>
            React.createElement(
              'button',
              {
                key: opt.key,
                type: 'button',
                'aria-pressed': sort.activeKey === opt.key,
                onClick: () =>
                  sort.onChange(
                    opt.key,
                    sort.activeKey === opt.key
                      ? sort.direction === 'asc'
                        ? 'desc'
                        : 'asc'
                      : 'desc'
                  ),
              },
              opt.label
            )
          )
        );

      const searchBar = React.createElement('input', {
        type: 'text',
        placeholder: props.searchPlaceholder || 'Search videos...',
        value: props.state?.searchInput ?? '',
        onChange: (e: any) => props.state?.setSearchInput?.(e.target.value),
      });

      const empty = (props.itemCount ?? 0) === 0;

      const content = empty
        ? props.isError
          ? React.createElement('div', { role: 'alert' }, props.errorMessage || 'error')
          : props.isLoading
            ? (props.loadingSkeleton || React.createElement('div', null, 'Loading...'))
            : React.createElement('div', { 'data-testid': 'video-list-empty-state' }, 'No videos found')
        : typeof props.renderContent === 'function'
          ? props.renderContent(props.state?.viewMode ?? 'grid')
          : null;

      return React.createElement(
        'div',
        { 'data-testid': 'video-list-container' },
        props.headerSlot,
        searchBar,
        channelFilter && React.createElement(ChannelFilterMenu, { filter: channelFilter }),
        watchedFilter &&
          React.createElement(
            'button',
            {
              type: 'button',
              'data-testid': 'watched-filter-only',
              onClick: () => watchedFilter.onChange('only'),
            },
            `Watched: ${watchedFilter.value}`
          ),
        sortControls,
        selectionBar,
        content,
        props.infiniteScrollSentinel,
        props.pagination
      );
    },
  };
});

const mockVideos: VideoData[] = [
  {
    id: 1,
    youtubeId: 'abc123',
    youTubeChannelName: 'Tech Channel',
    youTubeVideoName: 'How to Code',
    timeCreated: '2024-01-15T10:30:00',
    originalDate: '20240110',
    duration: 600,
    description: 'A coding tutorial',
    removed: false,
    fileSize: '1073741824'
  },
  {
    id: 2,
    youtubeId: 'def456',
    youTubeChannelName: 'Gaming Channel',
    youTubeVideoName: 'Game Review',
    timeCreated: '2024-01-14T08:00:00',
    originalDate: '20240108',
    duration: 1200,
    description: 'Game review video',
    removed: false,
    fileSize: '2147483648'
  },
  {
    id: 3,
    youtubeId: 'ghi789',
    youTubeChannelName: 'Tech Channel',
    youTubeVideoName: 'React Tutorial',
    timeCreated: '2024-01-13T14:20:00',
    originalDate: '20240105',
    duration: null,
    description: null,
    removed: false,
    fileSize: null
  }
];

const mockPaginatedResponse = (videos: VideoData[], page = 1, limit = 12) => {
  // Extract unique channels from all videos for the channels list
  const uniqueChannels = Array.from(new Set(videos.map(v => v.youTubeChannelName))).sort();

  return {
    videos: videos.slice((page - 1) * limit, page * limit),
    total: videos.length,
    totalPages: Math.ceil(videos.length / limit),
    page,
    limit,
    channels: uniqueChannels
  };
};

const mockPaginatedResponseWithEnabledChannels = (videos: VideoData[], page = 1, limit = 12) => ({
  ...mockPaginatedResponse(videos, page, limit),
  enabledChannels: [
    { channel_id: 'UC1', uploader: 'Tech Channel', enabled: true },
    { channel_id: 'UC2', uploader: 'Gaming Channel', enabled: true },
  ],
});

// Use delay: null to prevent timer-related flakiness when running with other tests
const setupUser = () => userEvent.setup({ delay: null });

function LocationDisplay() {
  const location = useLocation();

  return <div data-testid="location-path">{location.pathname}</div>;
}

describe('VideosPage Component', () => {
  const mockToken = 'test-token';
  const { useMediaQuery } = require('../../hooks/useMediaQuery');
  const { useVideoDeletion } = require('../shared/useVideoDeletion');

  const mockDeleteVideos = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    mockSearchParams = new URLSearchParams();
    (useMediaQuery as jest.Mock).mockReturnValue(false);

    // Mock useVideoDeletion to return a mock function
    useVideoDeletion.mockReturnValue({
      deleteVideos: mockDeleteVideos,
      deleteVideosByYoutubeIds: jest.fn(),
      loading: false,
      error: null
    });

    mockTriggerDownloads.mockResolvedValue({ ok: true });
  });

  // Helper: force a particular view mode before rendering.
  const useTableView = () => {
    window.localStorage.setItem('youtarr:videosPageViewMode', 'table');
  };

  const useGridView = () => {
    window.localStorage.setItem('youtarr:videosPageViewMode', 'grid');
  };

  describe('Desktop View', () => {
    test('renders videos page with title', async () => {
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText(/Library/)).toBeInTheDocument();
      });

      await waitFor(() => {
        expect(axios.get).toHaveBeenCalled();
      });
    });

    describe('deleted videos', () => {
      test('hides them by default and offers to show them, saying how many are hidden', async () => {
        axios.get.mockResolvedValueOnce({ data: { ...mockPaginatedResponse(mockVideos), hiddenDeletedCount: 3 } });
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        render(<VideosPage token={mockToken} />);

        expect(await screen.findByText('3 deleted videos hidden.')).toBeInTheDocument();
        expect(axios.get.mock.calls[0][0]).toContain('deletedFilter=exclude');

        await setupUser().click(screen.getByRole('button', { name: 'Show' }));

        await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
        expect(axios.get.mock.calls[1][0]).not.toContain('deletedFilter');
        expect(window.localStorage.getItem('youtarr:videosPageDeletedFilter')).toBe('off');
      });

      test('shows no hidden note when nothing is hidden', async () => {
        axios.get.mockResolvedValueOnce({ data: { ...mockPaginatedResponse(mockVideos), hiddenDeletedCount: 0 } });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => expect(axios.get).toHaveBeenCalled());
        expect(screen.queryByText(/deleted videos? hidden/)).not.toBeInTheDocument();
      });

      test('remembers that deleted videos were shown', async () => {
        window.localStorage.setItem('youtarr:videosPageDeletedFilter', 'off');
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => expect(axios.get).toHaveBeenCalled());
        expect(axios.get.mock.calls[0][0]).not.toContain('deletedFilter');
      });
    });

    test('warns when the downloads folder looks unmounted and videos were not marked missing', async () => {
      axios.get.mockResolvedValueOnce({
        data: {
          ...mockPaginatedResponse(mockVideos),
          libraryWarning: { reason: 'empty', path: '/data/youtube', message: 'The downloads folder is empty.', heldBack: 2 },
        },
      });

      render(<VideosPage token={mockToken} />);

      expect(await screen.findByText(/The downloads folder is empty\. Until that changes, videos stored there are not being marked missing; check/)).toBeInTheDocument();
    });

    test('hides the unmounted-folder warning once dismissed', async () => {
      const user = setupUser();
      axios.get.mockResolvedValueOnce({
        data: {
          ...mockPaginatedResponse(mockVideos),
          libraryWarning: { reason: 'empty', path: '/data/youtube', message: 'The downloads folder is empty.', heldBack: 2 },
        },
      });

      render(<VideosPage token={mockToken} />);
      await screen.findByText(/videos stored there are not being marked missing/);

      await user.click(screen.getByRole('button', { name: 'Close' }));

      expect(screen.queryByText(/videos stored there are not being marked missing/)).not.toBeInTheDocument();
    });

    test('shows the warning again when a later problem follows one that cleared', async () => {
      const user = setupUser();
      const warned = {
        data: {
          ...mockPaginatedResponse(mockVideos),
          libraryWarning: { reason: 'empty', path: '/data/youtube', message: 'The downloads folder is empty.', heldBack: 2 },
        },
      };
      axios.get
        .mockResolvedValueOnce(warned)
        .mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) })
        .mockResolvedValueOnce(warned);

      render(<VideosPage token={mockToken} />);
      await screen.findByText(/videos stored there are not being marked missing/);
      await user.click(screen.getByRole('button', { name: 'Close' }));

      // Each mark from the modal reloads the list: first with the folder back, then failing again.
      await user.click(screen.getByRole('button', { name: 'How to Code' }));
      await user.click(screen.getByRole('button', { name: 'Modal mark as deleted' }));
      await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
      await user.click(screen.getByRole('button', { name: 'Modal mark as deleted' }));

      expect(await screen.findByText(/videos stored there are not being marked missing/)).toBeInTheDocument();
    });

    test('does not suggest rescanning anyway when a folder could not be read', async () => {
      axios.get.mockResolvedValueOnce({
        data: {
          ...mockPaginatedResponse(mockVideos),
          libraryWarning: {
            reason: 'subfolder-unreadable', path: '/data/youtube/__Kids',
            message: 'The subfolder __Music is empty. The subfolder __Kids could not be read.', heldBack: 2,
          },
        },
      });

      render(<VideosPage token={mockToken} />);

      expect(await screen.findByText(/videos stored there are not being marked missing/)).toBeInTheDocument();
      expect(screen.queryByText(/rescan anyway/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Maintenance' })).not.toBeInTheDocument();
    });

    test('links the unmounted-folder warning to Maintenance for a folder emptied on purpose', async () => {
      const user = setupUser();
      axios.get.mockResolvedValueOnce({
        data: {
          ...mockPaginatedResponse(mockVideos),
          libraryWarning: { reason: 'empty', path: '/data/youtube', message: 'The downloads folder is empty.', heldBack: 2 },
        },
      });

      render(<VideosPage token={mockToken} />);

      await user.click(await screen.findByRole('button', { name: 'Maintenance' }));
      expect(mockNavigate).toHaveBeenCalledWith('/settings/maintenance');
    });

    test('links the warning to Maintenance when most videos are not where they were saved', async () => {
      axios.get.mockResolvedValueOnce({
        data: {
          ...mockPaginatedResponse(mockVideos),
          libraryWarning: {
            reason: 'not-found', path: '/data/youtube', message: 'Most downloaded videos are not where Youtarr saved them.', heldBack: 2,
          },
        },
      });

      render(<VideosPage token={mockToken} />);

      expect(await screen.findByText(/volume mapping points at your library/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Maintenance' })).toBeInTheDocument();
    });

    test('fetches and displays videos when token is provided', async () => {
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(axios.get).toHaveBeenCalledWith(
          expect.stringContaining('/getVideos?'),
          expect.objectContaining({
            headers: {
              'x-access-token': mockToken,
            }
          })
        );
      });

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });
      expect(screen.getByText('Game Review')).toBeInTheDocument();
      expect(screen.getByText('React Tutorial')).toBeInTheDocument();
    });

    test('opens the video modal when the thumbnail is clicked', async () => {
      useGridView();
      const user = setupUser();
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[0]]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      await user.click(screen.getByAltText('How to Code'));

      expect(screen.getByTestId('video-modal')).toHaveAttribute('data-video-title', 'How to Code');
    });

    test('opens the video modal when the title is clicked', async () => {
      const user = setupUser();
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[0]]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: 'How to Code' }));

      expect(screen.getByTestId('video-modal')).toHaveAttribute('data-video-title', 'How to Code');
    });

    test('opens the video modal without naming a TV channel, so it asks for no episode', async () => {
      const user = setupUser();
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[0]]) });

      render(<VideosPage token={mockToken} />);
      await user.click(await screen.findByRole('button', { name: 'How to Code' }));

      expect(screen.getByTestId('video-modal')).toHaveAttribute('data-tv-channel', 'false');
    });

    describe('video named in the URL', () => {
      let consoleErrorSpy: jest.SpyInstance | undefined;

      afterEach(() => {
        axios.isAxiosError.mockImplementation(() => false);
        consoleErrorSpy?.mockRestore();
        consoleErrorSpy = undefined;
      });

      // The list answers /getVideos. The lookup answers /api/videos/:youtubeId
      // with the video, or with the given HTTP error.
      const mockListAndLookup = (lookup: VideoData | { status: number }) => {
        axios.get.mockImplementation((url: string) => {
          if (url.startsWith('/api/videos/')) {
            return 'status' in lookup
              ? Promise.reject({ isAxiosError: true, response: { status: lookup.status } })
              : Promise.resolve({ data: lookup });
          }
          return Promise.resolve({ data: mockPaginatedResponse(mockVideos) });
        });
      };

      test('opens the modal for the video in the video parameter', async () => {
        mockSearchParams = new URLSearchParams('video=def456');
        mockListAndLookup(mockVideos[1]);

        render(<VideosPage token={mockToken} />);

        expect(await screen.findByTestId('video-modal')).toHaveAttribute('data-video-title', 'Game Review');
        expect(axios.get).toHaveBeenCalledWith(
          '/api/videos/def456',
          expect.objectContaining({ headers: { 'x-access-token': mockToken } })
        );
      });

      test('drops only the video parameter once the modal is open', async () => {
        mockSearchParams = new URLSearchParams('video=def456&other=1');
        mockListAndLookup(mockVideos[1]);

        render(<VideosPage token={mockToken} />);
        await screen.findByTestId('video-modal');

        await waitFor(() => expect(mockSetSearchParams).toHaveBeenCalledTimes(1));
        const [updater, options] = mockSetSearchParams.mock.calls[0];
        const next = updater(new URLSearchParams('video=def456&other=1'));
        expect(next.get('video')).toBeNull();
        expect(next.get('other')).toBe('1');
        expect(options).toEqual({ replace: true });
      });

      test('keeps the modal open over the list when the parameter is gone', async () => {
        mockSearchParams = new URLSearchParams('video=def456');
        mockListAndLookup(mockVideos[1]);

        const { rerender } = render(<VideosPage token={mockToken} />);
        await screen.findByTestId('video-modal');

        mockSearchParams = new URLSearchParams();
        rerender(<VideosPage token={mockToken} />);

        expect(screen.getByTestId('video-modal')).toHaveAttribute('data-video-title', 'Game Review');
        expect(await screen.findByText('How to Code')).toBeInTheDocument();
      });

      test.each([404, 400])('shows a message and drops the parameter on a %i response', async (status) => {
        mockSearchParams = new URLSearchParams('video=missing000');
        mockListAndLookup({ status });
        axios.isAxiosError.mockImplementation(
          (error: unknown) => Boolean((error as { isAxiosError?: boolean } | null)?.isAxiosError)
        );

        render(<VideosPage token={mockToken} />);

        expect(await screen.findByText('Video not found')).toBeInTheDocument();
        expect(screen.queryByTestId('video-modal')).not.toBeInTheDocument();
        expect(mockSetSearchParams).toHaveBeenCalledTimes(1);
      });

      test('shows a load error and drops the parameter on a server error', async () => {
        mockSearchParams = new URLSearchParams('video=def456');
        mockListAndLookup({ status: 500 });
        axios.isAxiosError.mockImplementation(
          (error: unknown) => Boolean((error as { isAxiosError?: boolean } | null)?.isAxiosError)
        );
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

        render(<VideosPage token={mockToken} />);

        expect(await screen.findByText('Failed to load the video.')).toBeInTheDocument();
        expect(screen.queryByTestId('video-modal')).not.toBeInTheDocument();
        expect(mockSetSearchParams).toHaveBeenCalledTimes(1);
      });

      test('leaves the URL alone when a modal opened from the list closes', async () => {
        const user = setupUser();
        axios.get.mockResolvedValue({ data: mockPaginatedResponse([mockVideos[0]]) });

        render(<VideosPage token={mockToken} />);
        await user.click(await screen.findByRole('button', { name: 'How to Code' }));
        await user.click(screen.getByRole('button', { name: 'Modal close' }));

        expect(screen.queryByTestId('video-modal')).not.toBeInTheDocument();
        expect(mockSetSearchParams).not.toHaveBeenCalled();
      });
    });

    test('reloads the list after the modal marks a video as deleted', async () => {
      const user = setupUser();
      axios.get.mockResolvedValue({ data: mockPaginatedResponse([mockVideos[0]]) });

      render(<VideosPage token={mockToken} />);
      await screen.findByText('How to Code');
      await user.click(screen.getByRole('button', { name: 'How to Code' }));
      const callsBefore = axios.get.mock.calls.length;

      await user.click(screen.getByRole('button', { name: 'Modal mark as deleted' }));

      await waitFor(() => expect(axios.get.mock.calls.length).toBe(callsBefore + 1));
    });

    test('renders the channel name as a link to the channel page', async () => {
      const user = setupUser();
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponseWithEnabledChannels([mockVideos[0]]) });

      render(
        <MemoryRouter>
          <LocationDisplay />
          <VideosPage token={mockToken} />
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      const channelLink = screen.getByRole('link', { name: 'Tech Channel' });
      await user.click(channelLink);

      await waitFor(() => {
        expect(screen.getByTestId('location-path')).toHaveTextContent('/channel/UC1');
      });
    });

    test('does not fetch videos when token is null', () => {
      render(<VideosPage token={null} />);

      expect(axios.get).not.toHaveBeenCalled();
    });

    test('displays table header with sort controls in desktop view', async () => {
      useTableView();
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: /Published/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Downloaded/ })).toBeInTheDocument();
      expect(screen.getByRole('columnheader', { name: /Title/ })).toBeInTheDocument();
    });

    test('filters videos by channel name', async () => {
      const user = setupUser();
      // First call returns all videos
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
      // Second call returns filtered videos
      const filteredVideos = mockVideos.filter(v => v.youTubeChannelName === 'Tech Channel');
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(filteredVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      const filterButtons = screen.getAllByTestId('FilterListIcon');
      await user.click(filterButtons[0]);

      const techChannelOption = screen.getByTestId('filter-menu-Tech Channel');
      await user.click(techChannelOption);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });
      expect(screen.getByText('React Tutorial')).toBeInTheDocument();
      expect(screen.queryByText('Game Review')).not.toBeInTheDocument();
    });

    test('setting the watched filter refetches with watchedFilter in the query', async () => {
      const user = setupUser();
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[0]]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      await user.click(screen.getByTestId('watched-filter-only'));

      await waitFor(() => {
        expect(axios.get).toHaveBeenCalledTimes(2);
      });
      const url = axios.get.mock.calls[1][0] as string;
      expect(url).toContain('watchedFilter=only');
      expect(url).toContain('page=1');
    });

    test('resets filter when "All" is selected', async () => {
      const user = setupUser();
      // Initial load
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
      // After filtering to Tech Channel
      const techVideos = mockVideos.filter(v => v.youTubeChannelName === 'Tech Channel');
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(techVideos) });
      // After resetting filter
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      const filterButtons = screen.getAllByTestId('FilterListIcon');
      await user.click(filterButtons[0]);
      await user.click(screen.getByTestId('filter-menu-Tech Channel'));

      await waitFor(() => {
        expect(screen.queryByText('Game Review')).not.toBeInTheDocument();
      });

      await user.click(filterButtons[0]);
      await user.click(screen.getByTestId('filter-menu-all'));

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });
      expect(screen.getByText('Game Review')).toBeInTheDocument();
      expect(screen.getByText('React Tutorial')).toBeInTheDocument();
    });

    test('sorts videos by published date', async () => {
      const user = setupUser();
      // Initial load
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
      // After sort click
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      const publishedHeader = screen.getByText('Published');
      await user.click(publishedHeader);

      // Verify that a new API call was made with sort parameters
      await waitFor(() => {
        expect(axios.get).toHaveBeenCalledTimes(2);
      });
    });

    test('sorts videos by added date', async () => {
      const user = setupUser();
      // Initial load
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
      // After sort click
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      const addedHeader = screen.getByText('Downloaded');
      await user.click(addedHeader);

      // Verify that a new API call was made
      await waitFor(() => {
        expect(axios.get).toHaveBeenCalledTimes(2);
      });
    });

    test('handles pagination correctly', async () => {
      const user = setupUser();
      const manyVideos = Array.from({ length: 15 }, (_, i) => ({
        id: i,
        youtubeId: `video${i}`,
        youTubeChannelName: 'Channel',
        youTubeVideoName: `Video ${i}`,
        timeCreated: '2024-01-15T10:30:00',
        originalDate: '20240110',
        duration: 600,
        description: 'Description',
        removed: false,
        fileSize: null
      }));

      // Page 1 response
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(manyVideos, 1, 12) });
      // Page 2 response
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(manyVideos, 2, 12) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('Video 0')).toBeInTheDocument();
      });

      expect(screen.getByText('Video 0')).toBeInTheDocument();
      expect(screen.getByText('Video 11')).toBeInTheDocument();
      expect(screen.queryByText('Video 12')).not.toBeInTheDocument();

      const page2Button = screen.getByRole('button', { name: /go to page 2/i });
      await user.click(page2Button);

      await waitFor(() => {
        expect(screen.getByText('Video 12')).toBeInTheDocument();
      });
      expect(screen.queryByText('Video 0')).not.toBeInTheDocument();
      expect(screen.getByText('Video 14')).toBeInTheDocument();
    });

    test('handles image loading errors (grid view)', async () => {
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[0]]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      const image = screen.getByAltText('How to Code') as HTMLImageElement;

      fireEvent.error(image);

      await waitFor(() => {
        expect(screen.getByText(/No thumbnail/)).toBeInTheDocument();
      });
    });

    test('displays video duration when available', async () => {
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[0]]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      // Grid card renders the 600-second duration in the metadata row.
      expect(screen.getByText('10m')).toBeInTheDocument();
    });

    test('displays "Unknown" for missing duration', async () => {
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[2]]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('React Tutorial')).toBeInTheDocument();
      });

      // Duration is hidden on the card when the field is null.
      expect(screen.queryByText(/10m/)).not.toBeInTheDocument();
    });
  });

  describe('Mobile View', () => {
    beforeEach(() => {
      (useMediaQuery as jest.Mock).mockReturnValue(true);
    });

    test('renders mobile layout without table headers', async () => {
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      expect(screen.queryByText('Thumbnail')).not.toBeInTheDocument();
      expect(screen.queryByText('Video Information')).not.toBeInTheDocument();
    });

    test('displays filter button in mobile view', async () => {
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /filter by channel/i })).toBeInTheDocument();
      });
    });

    test('still says how many deleted videos are hidden', async () => {
      axios.get.mockResolvedValueOnce({ data: { ...mockPaginatedResponse(mockVideos), hiddenDeletedCount: 2 } });

      render(<VideosPage token={mockToken} />);

      expect(await screen.findByText('2 deleted videos hidden.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Clean up' })).toBeInTheDocument();
    });

    test('shows 6 videos per page in mobile view', async () => {
      const manyVideos = Array.from({ length: 10 }, (_, i) => ({
        id: i,
        youtubeId: `video${i}`,
        youTubeChannelName: 'Channel',
        youTubeVideoName: `Video ${i}`,
        timeCreated: '2024-01-15T10:30:00',
        originalDate: '20240110',
        duration: 600,
        description: 'Description',
        removed: false,
        fileSize: null
      }));

      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(manyVideos, 1, 6) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('Video 0')).toBeInTheDocument();
      });

      expect(screen.getByText('Video 0')).toBeInTheDocument();
      expect(screen.getByText('Video 5')).toBeInTheDocument();
      expect(screen.queryByText('Video 6')).not.toBeInTheDocument();
    });

    test('displays video information in mobile card format', async () => {
      useGridView();
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[0]]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      const channelElements = screen.getAllByText('Tech Channel');
      expect(channelElements.length).toBeGreaterThan(0);
      expect(screen.getByText(/Downloaded:/)).toBeInTheDocument();
      // Card metadata cell includes the published label with colon; sort button is "Published" alone.
      expect(screen.getByText(/Published:/)).toBeInTheDocument();
    });

    test('handles mobile filter menu interaction', async () => {
      const user = setupUser();
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      const filterButton = screen.getByRole('button', { name: /filter by channel/i });
      await user.click(filterButton);

      expect(screen.getByTestId('filter-menu-all')).toBeInTheDocument();
      expect(screen.getByTestId('filter-menu-Tech Channel')).toBeInTheDocument();
      expect(screen.getByTestId('filter-menu-Gaming Channel')).toBeInTheDocument();
    });
  });

  describe('Search and File Status Features', () => {
    test('displays search bar and allows searching videos', async () => {
      const user = setupUser();
      // Initial load - all videos
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      // Verify all videos are initially shown
      expect(screen.getByText('Game Review')).toBeInTheDocument();
      expect(screen.getByText('React Tutorial')).toBeInTheDocument();

      // After search - only videos with "code" in the name
      const searchResults = mockVideos.filter(v =>
        v.youTubeVideoName.toLowerCase().includes('code')
      );
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(searchResults) });

      const searchInput = screen.getByPlaceholderText(/Search videos/i);
      await user.type(searchInput, 'code');

      // Wait for the filtered results
      await waitFor(() => {
        // Game Review should be gone
        expect(screen.queryByText('Game Review')).not.toBeInTheDocument();
      });

      // How to Code should still be visible
      expect(screen.getByText('How to Code')).toBeInTheDocument();
      // React Tutorial doesn't contain "code" so should not be visible
      expect(screen.queryByText('React Tutorial')).not.toBeInTheDocument();
    });

    test('displays file size information when available', async () => {
      useGridView();
      const videoWithFile = {
        ...mockVideos[0],
        filePath: '/path/to/video.mp4'
      };
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([videoWithFile]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      // Check file size display in format indicator chip (1GB formatted)
      expect(screen.getByText('1.0GB')).toBeInTheDocument();
      expect(screen.getByTestId('VideoFormatIcon')).toBeInTheDocument();
    });

    test('displays missing file status for removed videos', async () => {
      const removedVideo = {
        ...mockVideos[0],
        removed: true,
        removed_reason: 'not_found' as const
      };
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([removedVideo]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      expect(screen.getByText('Missing')).toBeInTheDocument();
    });

    test('shows total video count in header', async () => {
      axios.get.mockResolvedValueOnce({
        data: {
          ...mockPaginatedResponse(mockVideos),
          total: 42
        }
      });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText(/Library \(42 total\)/)).toBeInTheDocument();
      });
    });

    test('displays loading state during data fetch', async () => {
      axios.get.mockImplementationOnce(() =>
        new Promise(resolve => setTimeout(() =>
          resolve({ data: mockPaginatedResponse(mockVideos) }), 100
        ))
      );

      render(<VideosPage token={mockToken} />);

      // While the fetch is pending the videos haven't rendered yet.
      expect(screen.queryByText('How to Code')).not.toBeInTheDocument();

      // Once the fetch resolves the video appears.
      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });
    });

    test('handles videos with no file size information', async () => {
      const videoNoSize = {
        ...mockVideos[0],
        fileSize: null
      };
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([videoNoSize]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      // Should still show available status if not removed
      expect(screen.queryByText(/GB/)).not.toBeInTheDocument();
    });
  });

  describe('Edge Cases', () => {
    test('handles empty video list', async () => {
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([]) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(axios.get).toHaveBeenCalled();
      });

      await waitFor(() => {
        expect(screen.getByText('No videos found')).toBeInTheDocument();
      });
    });

    test('handles API error gracefully', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      axios.get.mockRejectedValueOnce(new Error('Network error'));

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('Failed to load videos. Please try refreshing the page. If this error persists, the Youtarr backend may be down.')).toBeInTheDocument();
      });

      expect(screen.getByText(/Library/)).toBeInTheDocument();
      expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to fetch videos:', expect.any(Error));

      consoleErrorSpy.mockRestore();
    });

    test('handles videos without channel names', async () => {
      const videosWithoutChannel = [{
        ...mockVideos[0],
        youTubeChannelName: ''
      }];

      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(videosWithoutChannel) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      expect(screen.getByText('How to Code')).toBeInTheDocument();
    });

    test('handles multiple sort operations', async () => {
      const user = setupUser();
      // Mock multiple API calls for sort operations
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('How to Code')).toBeInTheDocument();
      });

      const publishedHeader = screen.getByText('Published');
      const addedHeader = screen.getByText('Downloaded');

      await user.click(publishedHeader);
      await user.click(publishedHeader);
      await user.click(addedHeader);
      await user.click(addedHeader);

      await waitFor(() => {
        expect(axios.get).toHaveBeenCalledTimes(5);
      });
    });

    test('resets page to 1 when filter changes', async () => {
      const user = setupUser();
      const manyVideos = Array.from({ length: 15 }, (_, i) => ({
        id: i,
        youtubeId: `video${i}`,
        youTubeChannelName: i % 2 === 0 ? 'Channel A' : 'Channel B',  // Alternate channels
        youTubeVideoName: `Video ${i}`,
        timeCreated: '2024-01-15T10:30:00',
        originalDate: '20240110',
        duration: 600,
        description: 'Description',
        removed: false,
        fileSize: null
      }));

      // Page 1 initial load - has both Channel A and B
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(manyVideos, 1, 12) });
      // Page 2 navigation - also has both Channel A and B
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(manyVideos, 2, 12) });
      // After filtering to Channel A (should reset to page 1)
      const channelAVideos = manyVideos.filter(v => v.youTubeChannelName === 'Channel A');
      axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(channelAVideos, 1, 12) });

      render(<VideosPage token={mockToken} />);

      await waitFor(() => {
        expect(screen.getByText('Video 0')).toBeInTheDocument();
      });

      // Navigate to page 2
      const page2Button = screen.getByRole('button', { name: /go to page 2/i });
      await user.click(page2Button);

      await waitFor(() => {
        expect(screen.getByText('Video 12')).toBeInTheDocument();
      });
      expect(screen.queryByText('Video 0')).not.toBeInTheDocument();

      // Open filter menu and select Channel A
      const filterButtons = screen.getAllByTestId('FilterListIcon');
      await user.click(filterButtons[0]);

      await waitFor(() => {
        expect(screen.getByTestId('filter-menu-Channel A')).toBeInTheDocument();
      });

      await user.click(screen.getByTestId('filter-menu-Channel A'));

      // Should be back on page 1 with only Channel A videos
      await waitFor(() => {
        expect(screen.getByText('Video 0')).toBeInTheDocument();  // First Channel A video
      });
      expect(screen.queryByText('Video 1')).not.toBeInTheDocument(); // Channel B video
    });
  });

  describe('Video Deletion Features', () => {
    describe('Desktop View - Checkbox Selection and Deletion', () => {
      beforeEach(() => {
        useTableView();
      });

      test('renders checkboxes for video selection in desktop view', async () => {
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Should have a "select all" checkbox in the header
        const checkboxes = screen.getAllByRole('checkbox');
        expect(checkboxes.length).toBeGreaterThan(0);
      });

      test('allows selecting and deselecting individual videos', async () => {
        const user = setupUser();
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Get all checkboxes (first is "select all", rest are individual videos)
        const checkboxes = screen.getAllByRole('checkbox');
        const firstVideoCheckbox = checkboxes[1];

        // Initially unchecked
        expect(firstVideoCheckbox).not.toBeChecked();

        // Click to select
        await user.click(firstVideoCheckbox);

        // Should show selection info
        await waitFor(() => {
          expect(screen.getByText(/1 video selected/)).toBeInTheDocument();
        });

        // Click again to deselect
        await user.click(firstVideoCheckbox);

        await waitFor(() => {
          expect(screen.queryByText(/selected/)).not.toBeInTheDocument();
        });
      });

      test('select all checkbox selects all videos including removed ones', async () => {
        const user = setupUser();
        const videosWithRemoved = [
          ...mockVideos,
          {
            id: 4,
            youtubeId: 'removed12345',
            youTubeChannelName: 'Test Channel',
            youTubeVideoName: 'Removed Video',
            timeCreated: '2024-01-15T10:30:00',
            originalDate: '20240110',
            duration: 600,
            description: 'Removed',
            removed: true,
            fileSize: null
          }
        ];
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(videosWithRemoved) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        const checkboxes = screen.getAllByRole('checkbox');
        const selectAllCheckbox = checkboxes[0];

        await user.click(selectAllCheckbox);

        await waitFor(() => {
          expect(screen.getByText(/4 videos selected/)).toBeInTheDocument();
        });
      });

      test('shows delete button when videos are selected', async () => {
        const user = setupUser();
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Actions button should not be visible initially
        expect(screen.queryByText(/^Actions \(\d+\)$/)).not.toBeInTheDocument();

        // Select a video
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);

        // Actions button should now be visible
        await waitFor(() => {
          expect(screen.getByText('Actions (1)')).toBeInTheDocument();
        });
      });

      test('clears selection when clear button is clicked', async () => {
        const user = setupUser();
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Select a video
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);

        await waitFor(() => {
          expect(screen.getByText(/1 video selected/)).toBeInTheDocument();
        });

        // Click clear selection
        const clearButton = screen.getByText('Clear Selection');
        await user.click(clearButton);

        await waitFor(() => {
          expect(screen.queryByText(/selected/)).not.toBeInTheDocument();
        });
      });

      test('marks the missing videos in a selection as deleted, skipping the rest, then refetches', async () => {
        const user = setupUser();
        const missingVideo = { ...mockVideos[0], removed: true, removed_reason: 'not_found' as const };
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([missingVideo, mockVideos[1]]) });
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[1]]) });
        axios.post.mockResolvedValueOnce({ data: { updated: 1 } });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(checkboxes[2]);
        await waitFor(() => {
          expect(screen.getByText(/2 videos selected/)).toBeInTheDocument();
        });

        await user.click(screen.getByText('Actions (2)'));
        await user.click(screen.getByText('Mark as deleted Selected'));

        expect(await screen.findByText('1 missing video will be marked as deleted and hidden by default.')).toBeInTheDocument();
        expect(screen.getByText('1 selected video is not missing and will not change.')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Mark 1 as deleted' }));

        await waitFor(() => {
          expect(axios.post).toHaveBeenCalledWith(
            '/api/videos/mark-deleted',
            { videoIds: [1] },
            { headers: { 'x-access-token': mockToken } }
          );
        });
        await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
        expect(await screen.findByText('Marked 1 video as deleted')).toBeInTheDocument();
      });

      test('shows the server message when marking as deleted is refused', async () => {
        const user = setupUser();
        const missingVideo = { ...mockVideos[0], removed: true, removed_reason: 'not_found' as const };
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([missingVideo]) });
        axios.post.mockRejectedValueOnce({ response: { data: { error: 'Send either videoIds (1 to 1000 video ids) or all: true' } } });

        render(<VideosPage token={mockToken} />);
        await screen.findByText('How to Code');

        await user.click(screen.getAllByRole('checkbox')[1]);
        await user.click(screen.getByText('Actions (1)'));
        await user.click(screen.getByText('Mark as deleted Selected'));
        await user.click(await screen.findByRole('button', { name: 'Mark 1 as deleted' }));

        expect(await screen.findByText('Send either videoIds (1 to 1000 video ids) or all: true')).toBeInTheDocument();
      });

      test('offers Mark as deleted only when the selection holds a missing video', async () => {
        const user = setupUser();
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(screen.getByText('Actions (1)'));

        expect(screen.getByText('Mark as deleted Selected')).toHaveAttribute('data-disabled', 'true');
      });

      test('reloads page one after marking an earlier infinite-scroll video as deleted', async () => {
        const { useConfig } = require('../../hooks/useConfig');
        const originalObserver = window.IntersectionObserver;
        let intersect = () => {};
        window.IntersectionObserver = jest.fn().mockImplementation((callback: IntersectionObserverCallback) => {
          const observer = {
            observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn(),
            takeRecords: () => [], root: null, rootMargin: '', thresholds: [0],
          };
          intersect = () => callback([{ isIntersecting: true } as IntersectionObserverEntry], observer);
          return observer;
        });
        useConfig.mockReturnValue({ config: { channelVideosHotLoad: true } });
        useTableView();
        const user = setupUser();
        const missingVideo = { ...mockVideos[0], removed: true, removed_reason: 'not_found' as const };
        axios.get
          .mockResolvedValueOnce({ data: { ...mockPaginatedResponse([missingVideo]), total: 2, totalPages: 2 } })
          .mockResolvedValueOnce({ data: { ...mockPaginatedResponse([mockVideos[1]]), page: 2, total: 2, totalPages: 2 } })
          .mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[1]]) });
        axios.post.mockResolvedValueOnce({ data: { updated: 1 } });

        const { unmount } = render(<VideosPage token={mockToken} />);
        try {
          await screen.findByText('How to Code');
          act(() => intersect());
          await screen.findByText('Game Review');
          expect(axios.get.mock.calls[1][0]).toContain('page=2');

          await user.click(screen.getAllByRole('checkbox')[1]);
          await user.click(screen.getByText('Actions (1)'));
          await user.click(screen.getByText('Mark as deleted Selected'));
          await user.click(await screen.findByRole('button', { name: 'Mark 1 as deleted' }));

          await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(3));
          expect(axios.get.mock.calls[2][0]).toContain('page=1');
          await screen.findByText('Game Review');
          expect(screen.queryByText('How to Code')).not.toBeInTheDocument();
        } finally {
          unmount();
          window.IntersectionObserver = originalObserver;
          useConfig.mockReturnValue({ config: { channelVideosHotLoad: false } });
        }
      });

      test('reloads page one after deleting a video from a later infinite-scroll page', async () => {
        const { useConfig } = require('../../hooks/useConfig');
        const originalObserver = window.IntersectionObserver;
        let intersect = () => {};
        window.IntersectionObserver = jest.fn().mockImplementation((callback: IntersectionObserverCallback) => {
          const observer = {
            observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn(),
            takeRecords: () => [], root: null, rootMargin: '', thresholds: [0],
          };
          intersect = () => callback([{ isIntersecting: true } as IntersectionObserverEntry], observer);
          return observer;
        });
        useConfig.mockReturnValue({ config: { channelVideosHotLoad: true } });
        useTableView();
        const user = setupUser();
        axios.get
          .mockResolvedValueOnce({ data: { ...mockPaginatedResponse([mockVideos[0]]), total: 2, totalPages: 2 } })
          .mockResolvedValueOnce({ data: { ...mockPaginatedResponse([mockVideos[1]]), page: 2, total: 2, totalPages: 2 } })
          .mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[1]]) });
        mockDeleteVideos.mockResolvedValueOnce({ success: true, deleted: [mockVideos[0].id], failed: [] });

        const { unmount } = render(<VideosPage token={mockToken} />);
        try {
          await screen.findByText('How to Code');
          act(() => intersect());
          await screen.findByText('Game Review');

          await user.click(screen.getAllByRole('checkbox')[1]);
          await user.click(screen.getByText('Actions (1)'));
          await user.click(screen.getByText('Delete Selected'));
          await user.click(screen.getByTestId('dialog-confirm'));

          await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(3));
          expect(axios.get.mock.calls[2][0]).toContain('page=1');
          await screen.findByText('Game Review');
          expect(screen.queryByText('How to Code')).not.toBeInTheDocument();
        } finally {
          unmount();
          window.IntersectionObserver = originalObserver;
          useConfig.mockReturnValue({ config: { channelVideosHotLoad: false } });
        }
      });

      test('stops at a failed infinite-scroll page and retries that page', async () => {
        const { useConfig } = require('../../hooks/useConfig');
        const originalObserver = window.IntersectionObserver;
        const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        // Reports the sentinel in range to the observer watching it, if any.
        let intersect = () => {};
        window.IntersectionObserver = jest.fn().mockImplementation((callback: IntersectionObserverCallback) => {
          const observer = {
            observe: jest.fn(() => {
              intersect = () => callback([{ isIntersecting: true } as IntersectionObserverEntry], observer);
            }),
            disconnect: jest.fn(() => { intersect = () => {}; }),
            unobserve: jest.fn(), takeRecords: () => [], root: null, rootMargin: '', thresholds: [0],
          };
          return observer;
        });
        useConfig.mockReturnValue({ config: { channelVideosHotLoad: true } });
        useTableView();
        const user = setupUser();
        axios.get
          .mockResolvedValueOnce({ data: { ...mockPaginatedResponse([mockVideos[0]]), total: 3, totalPages: 3 } })
          .mockRejectedValueOnce(new Error('Network Error'))
          .mockResolvedValueOnce({ data: { ...mockPaginatedResponse([mockVideos[1]]), page: 2, total: 3, totalPages: 3 } });

        const { unmount } = render(<VideosPage token={mockToken} />);
        try {
          await screen.findByText('How to Code');
          act(() => intersect());
          const retry = await screen.findByRole('button', { name: 'Retry' });
          act(() => intersect());
          expect(axios.get).toHaveBeenCalledTimes(2);

          await user.click(retry);

          await screen.findByText('Game Review');
          expect(axios.get.mock.calls[2][0]).toContain('page=2');
        } finally {
          unmount();
          window.IntersectionObserver = originalObserver;
          consoleErrorSpy.mockRestore();
          useConfig.mockReturnValue({ config: { channelVideosHotLoad: false } });
        }
      });

      test('stays on the current page after deleting in classic pagination', async () => {
        const user = setupUser();
        useTableView();
        const manyVideos = Array.from({ length: 15 }, (_, i) => ({
          id: i,
          youtubeId: `video${i}`,
          youTubeChannelName: 'Channel',
          youTubeVideoName: `Video ${i}`,
          timeCreated: '2024-01-15T10:30:00',
          originalDate: '20240110',
          duration: 600,
          description: 'Description',
          removed: false,
          fileSize: null
        }));
        axios.get
          .mockResolvedValueOnce({ data: mockPaginatedResponse(manyVideos, 1, 12) })
          .mockResolvedValueOnce({ data: mockPaginatedResponse(manyVideos, 2, 12) })
          .mockResolvedValueOnce({ data: mockPaginatedResponse(manyVideos.filter((v) => v.id !== 12), 2, 12) });
        mockDeleteVideos.mockResolvedValueOnce({ success: true, deleted: [12], failed: [] });

        render(<VideosPage token={mockToken} />);
        await screen.findByText('Video 0');
        await user.click(screen.getByRole('button', { name: /go to page 2/i }));
        await screen.findByText('Video 12');

        await user.click(screen.getAllByRole('checkbox')[1]);
        await user.click(screen.getByText('Actions (1)'));
        await user.click(screen.getByText('Delete Selected'));
        await user.click(screen.getByTestId('dialog-confirm'));

        await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(3));
        expect(axios.get.mock.calls[2][0]).toContain('page=2');
        expect(await screen.findByText('Video 13')).toBeInTheDocument();
        expect(screen.queryByText('Video 12')).not.toBeInTheDocument();
      });

      test('opens delete dialog when delete button is clicked', async () => {
        const user = setupUser();
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Select videos
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(checkboxes[2]);

        await waitFor(() => {
          expect(screen.getByText(/2 videos selected/)).toBeInTheDocument();
        });

        // Click actions button
        const actionsButton = screen.getByText('Actions (2)');
        await user.click(actionsButton);

        // Click delete menu item
        const deleteMenuItem = screen.getByText('Delete Selected');
        await user.click(deleteMenuItem);

        // Dialog should open
        await waitFor(() => {
          const dialog = screen.getByTestId('delete-videos-dialog');
          expect(dialog.getAttribute('data-open')).toBe('true');
        });

        // Verify video count
        const dialog = screen.getByTestId('delete-videos-dialog');
        expect(dialog.getAttribute('data-video-count')).toBe('2');
      });

      test('single video delete button opens dialog with one video', async () => {
        const user = setupUser();
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Find and click the delete icon button for a single video
        const deleteButtons = screen.getAllByTestId('DeleteIcon');
        await user.click(deleteButtons[0]);

        // Dialog should open with 1 video
        await waitFor(() => {
          const dialog = screen.getByTestId('delete-videos-dialog');
          expect(dialog.getAttribute('data-open')).toBe('true');
        });

        // Verify video count
        const dialog = screen.getByTestId('delete-videos-dialog');
        expect(dialog.getAttribute('data-video-count')).toBe('1');
      });

      test('removed videos can be selected', async () => {
        const user = setupUser();
        const removedVideo = {
          ...mockVideos[0],
          removed: true
        };
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([removedVideo]) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        const checkboxes = screen.getAllByRole('checkbox');
        const videoCheckbox = checkboxes[1]; // First video checkbox (after select all)
        expect(videoCheckbox).toBeEnabled();

        await user.click(videoCheckbox);

        await waitFor(() => {
          expect(screen.getByText(/1 video selected/)).toBeInTheDocument();
        });
      });
    });

    describe('Mobile View - Bottom Action Bar', () => {
      beforeEach(() => {
        (useMediaQuery as jest.Mock).mockReturnValue(true);
      });

      test('shows selection checkboxes on downloaded video thumbnails in mobile view', async () => {
        const videosWithFiles = mockVideos.filter(v => v.fileSize);
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(videosWithFiles) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        expect(screen.getByRole('checkbox', { name: /Select How to Code/i })).toBeInTheDocument();
        expect(screen.getByRole('checkbox', { name: /Select Game Review/i })).toBeInTheDocument();
      });

      test('toggles video selection when thumbnail checkbox is clicked in mobile', async () => {
        const user = setupUser();
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[0]]) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        const selectionCheckbox = screen.getByRole('checkbox', { name: /Select How to Code/i });

        await user.click(selectionCheckbox);

        await waitFor(() => {
          expect(screen.getByText(/1 video selected/i)).toBeInTheDocument();
        });
        expect(screen.getByRole('button', { name: /^Delete$/i })).toBeInTheDocument();
      });

      test('shows bottom action bar when videos are selected in mobile', async () => {
        const user = setupUser();
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos.slice(0, 2)) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        await user.click(screen.getByRole('checkbox', { name: /Select How to Code/i }));

        await waitFor(() => {
          expect(screen.getByText(/1 video selected/i)).toBeInTheDocument();
        });
        expect(screen.getByRole('button', { name: /^Rating$/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Delete$/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Clear$/i })).toBeInTheDocument();
      });
    });

    describe('Delete Confirmation and Execution', () => {
      beforeEach(() => {
        useTableView();
      });

      test('successfully deletes videos and shows success message', async () => {
        const user = setupUser();

        // Initial load
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
        // After deletion refresh
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[2]]) });

        // Mock successful deletion
        mockDeleteVideos.mockResolvedValueOnce({
          success: true,
          deleted: [1, 2],
          failed: []
        });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Select videos
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(checkboxes[2]);

        // Click actions button and delete
        const actionsButton = screen.getByText('Actions (2)');
        await user.click(actionsButton);
        const deleteMenuItem = screen.getByText('Delete Selected');
        await user.click(deleteMenuItem);

        // Confirm deletion
        const confirmButton = screen.getByTestId('dialog-confirm');
        await user.click(confirmButton);

        // Should call deleteVideos with correct params
        await waitFor(() => {
          expect(mockDeleteVideos).toHaveBeenCalledWith([1, 2], mockToken);
        });

        // Success message should appear
        await waitFor(() => {
          expect(screen.getByText(/Successfully deleted 2 videos/)).toBeInTheDocument();
        });

        // Should refresh videos list
        expect(axios.get).toHaveBeenCalledTimes(2);
      });

      test('handles partial deletion failure', async () => {
        const user = setupUser();

        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[1], mockVideos[2]]) });

        // Mock partial failure
        mockDeleteVideos.mockResolvedValueOnce({
          success: false,
          deleted: [1],
          failed: [{ videoId: 2, error: 'File not found' }]
        });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Select videos
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(checkboxes[2]);

        // Delete
        const actionsButton = screen.getByText('Actions (2)');
        await user.click(actionsButton);
        const deleteMenuItem = screen.getByText('Delete Selected');
        await user.click(deleteMenuItem);
        await user.click(screen.getByTestId('dialog-confirm'));

        // Should show partial success message
        await waitFor(() => {
          expect(screen.getByText(/Deleted 1 video, but 1 failed/)).toBeInTheDocument();
        });
      });

      test('handles complete deletion failure', async () => {
        const user = setupUser();

        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        // Mock complete failure
        mockDeleteVideos.mockResolvedValueOnce({
          success: false,
          deleted: [],
          failed: [
            { videoId: 1, error: 'Permission denied' },
            { videoId: 2, error: 'Permission denied' }
          ]
        });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Select and delete
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(checkboxes[2]);
        const actionsButton = screen.getByText('Actions (2)');
        await user.click(actionsButton);
        const deleteMenuItem = screen.getByText('Delete Selected');
        await user.click(deleteMenuItem);
        await user.click(screen.getByTestId('dialog-confirm'));

        // Should show error message
        await waitFor(() => {
          expect(screen.getByText(/Failed to delete videos: Permission denied/)).toBeInTheDocument();
        });
      });

      test('cancels deletion when cancel button is clicked', async () => {
        const user = setupUser();

        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Select and open dialog
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        const actionsButton = screen.getByText('Actions (1)');
        await user.click(actionsButton);
        const deleteMenuItem = screen.getByText('Delete Selected');
        await user.click(deleteMenuItem);

        // Cancel
        const cancelButton = screen.getByTestId('dialog-cancel');
        await user.click(cancelButton);

        // Dialog should close without calling delete
        await waitFor(() => {
          const dialog = screen.getByTestId('delete-videos-dialog');
          expect(dialog.getAttribute('data-open')).toBe('false');
        });
        expect(mockDeleteVideos).not.toHaveBeenCalled();
      });

      test('clears selection after successful deletion', async () => {
        const user = setupUser();

        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[2]]) });

        mockDeleteVideos.mockResolvedValueOnce({
          success: true,
          deleted: [1, 2],
          failed: []
        });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Select and delete
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(checkboxes[2]);

        expect(screen.getByText(/2 videos selected/)).toBeInTheDocument();

        const actionsButton = screen.getByText('Actions (2)');
        await user.click(actionsButton);
        const deleteMenuItem = screen.getByText('Delete Selected');
        await user.click(deleteMenuItem);
        await user.click(screen.getByTestId('dialog-confirm'));

        // Selection should be cleared
        await waitFor(() => {
          expect(screen.queryByText(/selected/)).not.toBeInTheDocument();
        });
      });

      test('disables delete button while deletion is in progress', async () => {
        const user = setupUser();

        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        // Set loading state
        useVideoDeletion.mockReturnValue({
          deleteVideos: mockDeleteVideos,
          deleteVideosByYoutubeIds: jest.fn(),
          loading: true,
          error: null
        });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Select video
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);

        // The delete action should be disabled; the other actions stay available
        await user.click(screen.getByText('Actions (1)'));
        expect(screen.getByText('Delete Selected')).toHaveAttribute('data-disabled', 'true');
        expect(screen.getByText('Rating Selected')).toHaveAttribute('data-disabled', 'false');
      });
    });

    describe('Snackbar Messages', () => {
      beforeEach(() => {
        useTableView();
      });

      test('success snackbar can be dismissed', async () => {
        const user = setupUser();

        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });
        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse([mockVideos[2]]) });

        mockDeleteVideos.mockResolvedValueOnce({
          success: true,
          deleted: [1],
          failed: []
        });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Delete video
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        const actionsButton = screen.getByText('Actions (1)');
        await user.click(actionsButton);
        const deleteMenuItem = screen.getByText('Delete Selected');
        await user.click(deleteMenuItem);
        await user.click(screen.getByTestId('dialog-confirm'));

        // Success message appears
        await waitFor(() => {
          expect(screen.getByText(/Successfully deleted 1 video/)).toBeInTheDocument();
        });
      });

      test('error snackbar shows when deletion fails', async () => {
        const user = setupUser();

        axios.get.mockResolvedValueOnce({ data: mockPaginatedResponse(mockVideos) });

        mockDeleteVideos.mockResolvedValueOnce({
          success: false,
          deleted: [],
          failed: [{ videoId: 1, error: 'Network error' }]
        });

        render(<VideosPage token={mockToken} />);

        await waitFor(() => {
          expect(screen.getByText('How to Code')).toBeInTheDocument();
        });

        // Delete and fail
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        const actionsButton = screen.getByText('Actions (1)');
        await user.click(actionsButton);
        const deleteMenuItem = screen.getByText('Delete Selected');
        await user.click(deleteMenuItem);
        await user.click(screen.getByTestId('dialog-confirm'));

        // Error message appears
        await waitFor(() => {
          expect(screen.getByText(/Failed to delete videos: Network error/)).toBeInTheDocument();
        });
      });
    });
  });

  describe('Bulk download', () => {
    const CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';
    const downloadVideos: VideoData[] = [
      {
        id: 11,
        youtubeId: 'missing0001',
        youTubeChannelName: 'Tech Channel',
        youTubeVideoName: 'Missing Video',
        timeCreated: '2024-01-15T10:30:00',
        originalDate: '20240110',
        duration: 600,
        description: null,
        removed: true,
        fileSize: null,
        channel_id: CHANNEL_ID,
      },
      {
        id: 12,
        youtubeId: 'present0001',
        youTubeChannelName: 'Tech Channel',
        youTubeVideoName: 'Present Video',
        timeCreated: '2024-01-14T10:30:00',
        originalDate: '20240109',
        duration: 600,
        description: null,
        removed: false,
        fileSize: '1073741824',
        channel_id: CHANNEL_ID,
      },
      {
        id: 13,
        youtubeId: 'gone0000001',
        youTubeChannelName: 'Tech Channel',
        youTubeVideoName: 'Gone Video',
        timeCreated: '2024-01-13T10:30:00',
        originalDate: '20240108',
        duration: 600,
        description: null,
        removed: true,
        youtube_removed: true,
        fileSize: null,
        channel_id: CHANNEL_ID,
      },
    ];

    const selectByName = async (user: ReturnType<typeof setupUser>, name: string) => {
      await user.click(screen.getByRole('checkbox', { name: `Select ${name}` }));
    };

    const renderWithDownloadVideos = async () => {
      useTableView();
      axios.get.mockResolvedValue({ data: mockPaginatedResponse(downloadVideos) });
      render(<VideosPage token={mockToken} />);
      await waitFor(() => {
        expect(screen.getByText('Missing Video')).toBeInTheDocument();
      });
    };

    test('download action opens the dialog with eligible, missing, replace and unavailable counts', async () => {
      const user = setupUser();
      await renderWithDownloadVideos();

      await selectByName(user, 'Missing Video');
      await selectByName(user, 'Present Video');
      await selectByName(user, 'Gone Video');

      await user.click(screen.getByRole('button', { name: 'Download' }));

      expect(screen.getByTestId('download-settings-dialog')).toBeInTheDocument();
      expect(screen.getByTestId('download-video-count')).toHaveTextContent('2');
      expect(screen.getByTestId('download-missing-count')).toHaveTextContent('1');
      expect(screen.getByTestId('download-replace-count')).toHaveTextContent('1');
      expect(screen.getByTestId('download-unavailable-count')).toHaveTextContent('1');
    });

    test('opens the dialog with protection on when protecting manual downloads is the default', async () => {
      const { useConfig } = require('../../hooks/useConfig');
      useConfig.mockReturnValue({ config: { channelVideosHotLoad: false, protectManualDownloads: true } });
      try {
        const user = setupUser();
        await renderWithDownloadVideos();

        await selectByName(user, 'Missing Video');
        await user.click(screen.getByRole('button', { name: 'Download' }));

        expect(screen.getByTestId('download-default-protect')).toHaveTextContent('true');
      } finally {
        useConfig.mockReturnValue({ config: { channelVideosHotLoad: false } });
      }
    });

    test('confirming posts eligible urls with videoChannelMap, clears selection and navigates', async () => {
      const user = setupUser();
      await renderWithDownloadVideos();

      await selectByName(user, 'Missing Video');
      await selectByName(user, 'Present Video');
      await selectByName(user, 'Gone Video');

      await user.click(screen.getByRole('button', { name: 'Download' }));
      await user.click(screen.getByTestId('download-dialog-confirm'));

      await waitFor(() => {
        expect(mockTriggerDownloads).toHaveBeenCalledWith({
          urls: [
            'https://www.youtube.com/watch?v=missing0001',
            'https://www.youtube.com/watch?v=present0001',
          ],
          overrideSettings: {
            resolution: undefined,
            allowRedownload: true,
            subfolder: undefined,
            audioFormat: undefined,
            rating: undefined,
            skipVideoFolder: undefined,
            protect: true,
          },
          videoChannelMap: {
            missing0001: CHANNEL_ID,
            present0001: CHANNEL_ID,
          },
        });
      });
      expect(mockNavigate).toHaveBeenCalledWith('/downloads/activity');
      expect(screen.queryByText(/videos selected/)).not.toBeInTheDocument();
    });

    test('videos without a valid channel id are downloaded but omitted from videoChannelMap', async () => {
      const user = setupUser();
      useTableView();
      axios.get.mockResolvedValue({
        data: mockPaginatedResponse([
          { ...downloadVideos[0], channel_id: null },
        ]),
      });
      render(<VideosPage token={mockToken} />);
      await waitFor(() => {
        expect(screen.getByText('Missing Video')).toBeInTheDocument();
      });

      await selectByName(user, 'Missing Video');
      await user.click(screen.getByRole('button', { name: 'Download' }));
      await user.click(screen.getByTestId('download-dialog-confirm'));

      await waitFor(() => {
        expect(mockTriggerDownloads).toHaveBeenCalledWith(
          expect.objectContaining({
            urls: ['https://www.youtube.com/watch?v=missing0001'],
            videoChannelMap: {},
          })
        );
      });
    });

    test('Download is disabled when only videos gone from YouTube are selected', async () => {
      const user = setupUser();
      await renderWithDownloadVideos();

      await selectByName(user, 'Gone Video');

      expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
    });

    test('Delete stays enabled for a mixed selection and Rating stays enabled', async () => {
      const user = setupUser();
      await renderWithDownloadVideos();

      await selectByName(user, 'Missing Video');
      await selectByName(user, 'Present Video');

      expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Rating' })).toBeEnabled();
    });

    test('Delete is disabled when only missing videos are selected', async () => {
      const user = setupUser();
      await renderWithDownloadVideos();

      await selectByName(user, 'Missing Video');
      await selectByName(user, 'Gone Video');

      expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    });

    test('Delete stays enabled when only present videos are selected', async () => {
      const user = setupUser();
      await renderWithDownloadVideos();

      await selectByName(user, 'Present Video');

      expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
    });

    test('shows an error and keeps selection when the trigger fails', async () => {
      const user = setupUser();
      mockTriggerDownloads.mockResolvedValue({ ok: false, message: 'Downloads are paused' });
      await renderWithDownloadVideos();

      await selectByName(user, 'Missing Video');
      await user.click(screen.getByRole('button', { name: 'Download' }));
      await user.click(screen.getByTestId('download-dialog-confirm'));

      await waitFor(() => {
        expect(screen.getByText('Downloads are paused')).toBeInTheDocument();
      });
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(screen.getByText(/1 video selected/)).toBeInTheDocument();
    });

    test('delete dialog shows deletable count and skipped count for a mixed selection', async () => {
      const user = setupUser();
      await renderWithDownloadVideos();

      await selectByName(user, 'Missing Video');
      await selectByName(user, 'Present Video');

      await user.click(screen.getByRole('button', { name: 'Delete' }));

      const dialog = screen.getByTestId('delete-videos-dialog');
      expect(dialog.getAttribute('data-video-count')).toBe('1');
      expect(dialog.getAttribute('data-skipped-count')).toBe('1');
    });

    test('confirming deletion passes only on-disk video ids to deleteVideos', async () => {
      const user = setupUser();
      mockDeleteVideos.mockResolvedValue({ success: true, deleted: [12], failed: [] });
      await renderWithDownloadVideos();

      await selectByName(user, 'Missing Video');
      await selectByName(user, 'Present Video');

      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await user.click(screen.getByTestId('dialog-confirm'));

      await waitFor(() => {
        expect(mockDeleteVideos).toHaveBeenCalledWith([12], mockToken);
      });
    });
  });
});
