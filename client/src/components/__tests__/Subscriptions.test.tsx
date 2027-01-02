import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import axios from 'axios';
import useMediaQuery from '../../hooks/useMediaQuery';
import Subscriptions from '../Subscriptions';
import { renderWithProviders, createMockWebSocketContext, deliverSocketMessage } from '../../test-utils';
import { Channel } from '../../types/Channel';

// Mock custom hooks
jest.mock('../../hooks/useMediaQuery');

// Mock react-router-dom
const mockNavigate = jest.fn();
let mockLocationState: unknown = null;
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
  useLocation: () => ({ state: mockLocationState, pathname: '/subscriptions' }),
}));

// Mock custom hooks
const mockRefetchChannels = jest.fn();
const mockLookupChannel = jest.fn();
const mockAddPendingChannel = jest.fn();
const mockUpdatePendingChannel = jest.fn();
const mockQueueChannelForDeletion = jest.fn();
const mockUndoChanges = jest.fn();
const mockSaveChanges = jest.fn();
const mockUnsubscribePlaylist = jest.fn();
const mockRefetchPlaylists = jest.fn();

jest.mock('../Subscriptions/hooks/useChannelList', () => ({
  useChannelList: jest.fn(),
}));

jest.mock('../Subscriptions/hooks/useChannelMutations', () => ({
  useChannelMutations: jest.fn(),
}));

jest.mock('../../hooks/useConfig', () => ({
  useConfig: jest.fn(),
}));

// Mock child components
jest.mock('../Subscriptions/components/ChannelCard', () => ({
  __esModule: true,
  default: function MockChannelCard({ channel, onDelete, isPendingAddition, onEditPending }: any) {
    const React = require('react');
    return React.createElement('div', {
      'data-testid': `channel-card-${channel.url}`,
      'data-pending': isPendingAddition,
    },
      React.createElement('div', null, channel.uploader),
      React.createElement('button', {
        'data-testid': `delete-${channel.url}`,
        onClick: onDelete,
      }, 'Delete'),
      onEditPending && React.createElement('button', {
        'data-testid': `edit-${channel.url}`,
        onClick: onEditPending,
      }, 'Edit')
    );
  }
}));

jest.mock('../Subscriptions/components/ChannelListRow', () => ({
  __esModule: true,
  default: function MockChannelListRow({ channel, onDelete, isPendingAddition, onEditPending }: any) {
    const React = require('react');
    return React.createElement('div', {
      'data-testid': `channel-row-${channel.url}`,
      'data-pending': isPendingAddition,
    },
      React.createElement('div', null, channel.uploader),
      React.createElement('button', {
        'data-testid': `delete-${channel.url}`,
        onClick: onDelete,
      }, 'Delete'),
      onEditPending && React.createElement('button', {
        'data-testid': `edit-${channel.url}`,
        onClick: onEditPending,
      }, 'Edit')
    );
  },
  CHANNEL_LIST_DESKTOP_TEMPLATE: '2fr 1fr 1fr 1fr auto',
  CHANNEL_LIST_DESKTOP_TEMPLATE_WITH_TYPE: '2fr 72px 1fr 1fr 1fr auto',
}));

jest.mock('../Subscriptions/components/AddChannelSettingsDialog', () => ({
  __esModule: true,
  default: function MockAddChannelSettingsDialog({ open, channel, mode, onConfirm, onClose }: any) {
    const React = require('react');
    if (!open || !channel) return null;
    return React.createElement('div', { 'data-testid': 'add-channel-settings-dialog', 'data-mode': mode },
      React.createElement('div', null, `Dialog for ${channel.uploader}`),
      React.createElement('button', {
        onClick: () => onConfirm({
          auto_download_enabled_tabs: 'short',
          video_quality: '720',
          audio_format: null,
          sub_folder: null,
        }),
      }, 'Confirm settings'),
      React.createElement('button', { onClick: onClose }, 'Cancel settings')
    );
  }
}));

jest.mock('../Subscriptions/components/PendingSaveBanner', () => ({
  __esModule: true,
  default: function MockPendingSaveBanner({ show }: any) {
    const React = require('react');
    return show ? React.createElement('div', { 'data-testid': 'pending-save-banner' }, 'Pending changes') : null;
  }
}));

jest.mock('../Subscriptions/HelpDialog', () => ({
  __esModule: true,
  default: function MockHelpDialog({ open, onClose }: any) {
    const React = require('react');
    return open ? React.createElement('div', {
      'data-testid': 'help-dialog',
      onClick: onClose,
    }, 'Help Dialog') : null;
  }
}));

jest.mock('../Subscriptions/components/AddPlaylistDialog', () => ({
  __esModule: true,
  default: function MockAddPlaylistDialog({ open, initialUrl, onSubscribed }: any) {
    const React = require('react');
    return React.createElement(
      'div',
      {
        'data-testid': 'add-playlist-dialog',
        'data-open': open ? 'true' : 'false',
        'data-initial-url': initialUrl ?? '',
      },
      React.createElement(
        'button',
        { type: 'button', onClick: () => onSubscribed && onSubscribed({ playlist_id: 'PLabc' }) },
        'mock-subscribe'
      )
    );
  }
}));

jest.mock('../Subscriptions/components/PlaylistListBlock', () => ({
  __esModule: true,
  default: function MockPlaylistListBlock({ playlists, onDelete }: any) {
    const React = require('react');
    return React.createElement(
      'div',
      { 'data-testid': 'playlist-list-block' },
      (playlists || []).map((playlist: any) =>
        React.createElement('button', {
          key: playlist.playlist_id,
          'data-testid': `delete-playlist-${playlist.playlist_id}`,
          onClick: () => onDelete && onDelete(playlist),
        }, `delete-${playlist.title}`)
      )
    );
  }
}));

jest.mock('../../hooks/usePlaylistList', () => ({
  usePlaylistList: jest.fn(),
}));

jest.mock('../../hooks/usePlaylistMutations', () => ({
  usePlaylistMutations: jest.fn(),
}));

const { useChannelList } = require('../Subscriptions/hooks/useChannelList');
const { useChannelMutations } = require('../Subscriptions/hooks/useChannelMutations');
const { useConfig } = require('../../hooks/useConfig');
const { usePlaylistList } = require('../../hooks/usePlaylistList');
const { usePlaylistMutations } = require('../../hooks/usePlaylistMutations');

describe('Subscriptions Component', () => {
  const mockToken = 'test-token';

  const mockChannels: Channel[] = [
    {
      url: 'https://www.youtube.com/@channel1',
      uploader: 'Test Channel 1',
      channel_id: 'UC1234',
      auto_download_enabled_tabs: 'video',
      sub_folder: null,
      video_quality: '1080',
    },
    {
      url: 'https://www.youtube.com/@channel2',
      uploader: 'Test Channel 2',
      channel_id: 'UC5678',
      auto_download_enabled_tabs: 'video,short',
      sub_folder: 'music',
      video_quality: '720',
    },
  ];

  const renderSubscriptions = (props = {}) => {
    const wsCtx = createMockWebSocketContext();
    return renderWithProviders(
      <Subscriptions token={mockToken} {...props} />,
      { websocketValue: wsCtx }
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (useMediaQuery as jest.Mock).mockReturnValue(false);
    mockNavigate.mockClear();
    mockLocationState = null;

    // Default mock responses
    useChannelList.mockReturnValue({
      channels: [],
      total: 0,
      totalPages: 1,
      loading: false,
      error: null,
      refetch: mockRefetchChannels,
      subFolders: [],
    });

    useChannelMutations.mockReturnValue({
      pendingAdditions: [],
      deletedChannels: [],
      isAddingChannel: false,
      isSaving: false,
      lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
      queueChannelForDeletion: mockQueueChannelForDeletion,
      undoChanges: mockUndoChanges,
      saveChanges: mockSaveChanges,
      hasPendingChanges: false,
    });

    useConfig.mockReturnValue({
      config: { preferredResolution: '1080' },
    });

    usePlaylistList.mockReturnValue({
      playlists: [],
      total: 0,
      loading: false,
      error: null,
      refetch: mockRefetchPlaylists,
    });

    usePlaylistMutations.mockReturnValue({
      unsubscribe: mockUnsubscribePlaylist,
      error: null,
      pending: false,
    });
  });

  describe('Component Rendering', () => {
    test('renders without crashing', () => {
      renderSubscriptions();
      expect(screen.getByText('Channels & Playlists')).toBeInTheDocument();
    });

    test('throws error when WebSocketContext is not provided', () => {
      const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

      expect(() => {
        render(<Subscriptions token={mockToken} />);
      }).toThrow('WebSocketContext not found');

      spy.mockRestore();
    });

    test('displays help button', () => {
      renderSubscriptions();
      const helpButton = screen.getByRole('button', { name: /learn how channel downloads work/i });
      expect(helpButton).toBeInTheDocument();
    });

    test('displays add channel input and button', () => {
      renderSubscriptions();
      expect(screen.getByPlaceholderText('Paste a channel URL or @handle')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^channel$/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /import/i })).toBeInTheDocument();
    });

    test('shows loading state when fetching channels', () => {
      useChannelList.mockReturnValue({
        channels: [],
        total: 0,
        totalPages: 1,
        loading: true,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();
      expect(screen.getByRole('progressbar')).toBeInTheDocument();
    });

    test('stops loading more channels after a failed load and offers a retry', async () => {
      const originalObserver = window.IntersectionObserver;
      const observerMock = jest.fn(() => ({ observe: jest.fn(), disconnect: jest.fn() }));
      window.IntersectionObserver = observerMock as unknown as typeof IntersectionObserver;
      useConfig.mockReturnValue({ config: { preferredResolution: '1080', channelVideosHotLoad: true } });
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 4,
        totalPages: 2,
        loading: false,
        error: 'Failed to load channels',
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      try {
        renderSubscriptions();
        await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

        expect(mockRefetchChannels).toHaveBeenCalledTimes(1);
        expect(observerMock).not.toHaveBeenCalled();
      } finally {
        window.IntersectionObserver = originalObserver;
      }
    });

    test('keeps channel list rendered during a refetch when items already loaded', () => {
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: true,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();
      expect(screen.getByTestId(`channel-row-${mockChannels[0].url}`)).toBeInTheDocument();
      expect(screen.getByTestId(`channel-row-${mockChannels[1].url}`)).toBeInTheDocument();
      expect(screen.getAllByRole('progressbar').length).toBeGreaterThan(0);
    });

    test('shows error message when channel fetch fails', () => {
      useChannelList.mockReturnValue({
        channels: [],
        total: 0,
        totalPages: 1,
        loading: false,
        error: 'Failed to load channels',
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText('Failed to load channels')).toBeInTheDocument();
    });

    test('displays channels in list view', () => {
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();
      expect(screen.getByTestId(`channel-row-${mockChannels[0].url}`)).toBeInTheDocument();
      expect(screen.getByTestId(`channel-row-${mockChannels[1].url}`)).toBeInTheDocument();
    });

    test('shows no channels message when empty', () => {
      renderSubscriptions();
      expect(screen.getByText('No channels found. Try adjusting your filter.')).toBeInTheDocument();
    });

    test('displays total channel count', () => {
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 42,
        totalPages: 3,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();
      expect(screen.getByText('Total channels: 42')).toBeInTheDocument();
    });
  });

  describe('View Mode Toggle', () => {
    test('renders view mode toggle buttons on desktop', () => {
      renderSubscriptions();
      expect(screen.getByLabelText('List view')).toBeInTheDocument();
      expect(screen.getByLabelText('Grid view')).toBeInTheDocument();
    });

    test('renders the mobile view mode toggle on mobile', () => {
      (useMediaQuery as jest.Mock).mockReturnValue(true);
      renderSubscriptions();
      expect(screen.getByLabelText('List view')).toBeInTheDocument();
      expect(screen.getByLabelText('Grid view')).toBeInTheDocument();
    });

    test('switches to grid view when grid button clicked', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();

      await user.click(screen.getByLabelText('Grid view'));

      await waitFor(() => {
        expect(screen.getByTestId(`channel-card-${mockChannels[0].url}`)).toBeInTheDocument();
      });
    });

    test('displays list column headers in list view on desktop', () => {
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();
      expect(screen.getAllByText('Channel').length).toBeGreaterThan(0);
      expect(screen.getByText('Quality / Folder')).toBeInTheDocument();
      expect(screen.getByText('Auto downloads')).toBeInTheDocument();
      expect(screen.getByText('Filters')).toBeInTheDocument();
    });

    describe('download percentage info', () => {
      const withChannels = () => useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      test('appears once, in the list header, on desktop', () => {
        withChannels();

        renderSubscriptions();

        expect(screen.getAllByRole('button', { name: 'Download percentage info' })).toHaveLength(1);
      });

      test('stays available once in grid view', async () => {
        const user = userEvent.setup();
        withChannels();
        renderSubscriptions();

        await user.click(screen.getByLabelText('Grid view'));

        await waitFor(() => {
          expect(screen.getAllByRole('button', { name: 'Download percentage info' })).toHaveLength(1);
        });
      });

      test('appears once in the mobile toolbar', () => {
        (useMediaQuery as jest.Mock).mockReturnValue(true);
        withChannels();

        renderSubscriptions();

        expect(screen.getAllByRole('button', { name: 'Download percentage info' })).toHaveLength(1);
      });
    });
  });

  describe('Adding Channels', () => {
    test('adds channel when Channel button clicked', async () => {
      const user = userEvent.setup();
      mockLookupChannel.mockResolvedValue({ success: true });

      renderSubscriptions();

      const input = screen.getByPlaceholderText('Paste a channel URL or @handle');
      await user.type(input, 'https://www.youtube.com/@newchannel');
      await user.click(screen.getByRole('button', { name: /^channel$/i }));

      await waitFor(() => {
        expect(mockLookupChannel).toHaveBeenCalledWith('https://www.youtube.com/@newchannel');
      });
    });

    test('adds channel when Enter key pressed in input', async () => {
      const user = userEvent.setup();
      mockLookupChannel.mockResolvedValue({ success: true });

      renderSubscriptions();

      const input = screen.getByPlaceholderText('Paste a channel URL or @handle');
      await user.type(input, 'https://www.youtube.com/@newchannel');
      await user.keyboard('{Enter}');

      await waitFor(() => {
        expect(mockLookupChannel).toHaveBeenCalledWith('https://www.youtube.com/@newchannel');
      });
    });

    test('does not add channel when input is empty', () => {
      renderSubscriptions();

      const addButton = screen.getByRole('button', { name: /^channel$/i });
      // Button should be disabled when input is empty
      expect(addButton).toBeDisabled();
      expect(mockLookupChannel).not.toHaveBeenCalled();
    });

    test('clears input after successful channel add', async () => {
      const user = userEvent.setup();
      mockLookupChannel.mockResolvedValue({ success: true });

      renderSubscriptions();

      const input = screen.getByPlaceholderText('Paste a channel URL or @handle') as HTMLInputElement;
      await user.type(input, 'https://www.youtube.com/@newchannel');
      await user.click(screen.getByRole('button', { name: /^channel$/i }));

      await waitFor(() => {
        expect(input.value).toBe('');
      });
    });

    test('shows error dialog when channel add fails', async () => {
      const user = userEvent.setup();
      mockLookupChannel.mockResolvedValue({
        success: false,
        message: 'Channel not found'
      });

      renderSubscriptions();

      const input = screen.getByPlaceholderText('Paste a channel URL or @handle');
      await user.type(input, 'https://www.youtube.com/@invalid');
      await user.click(screen.getByRole('button', { name: /^channel$/i }));

      await waitFor(() => {
        expect(screen.getByText('Channel not found')).toBeInTheDocument();
      });
    });

    test('disables add button when channel is being added', () => {
      useChannelMutations.mockReturnValue({
        pendingAdditions: [],
        deletedChannels: [],
        isAddingChannel: true,
        isSaving: false,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: false,
      });

      renderSubscriptions();
      expect(screen.getByRole('button', { name: /looking up/i })).toBeDisabled();
    });

    test('shows success message when channel add returns message', async () => {
      const user = userEvent.setup();
      mockLookupChannel.mockResolvedValue({
        success: true,
        message: 'Channel already exists'
      });

      renderSubscriptions();

      const input = screen.getByPlaceholderText('Paste a channel URL or @handle');
      await user.type(input, 'https://www.youtube.com/@existing');
      await user.click(screen.getByRole('button', { name: /^channel$/i }));

      await waitFor(() => {
        expect(screen.getByText('Channel already exists')).toBeInTheDocument();
      });
    });

    const lookedUpChannel = {
      url: 'https://www.youtube.com/@newchannel',
      uploader: 'New Channel',
      channel_id: 'UCnew',
      available_tabs: 'videos,shorts',
      auto_download_enabled_tabs: 'video',
      restored: false,
    };
    const chosenSettings = {
      auto_download_enabled_tabs: 'short',
      video_quality: '720',
      audio_format: null,
      sub_folder: null,
    };

    const lookUp = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(screen.getByPlaceholderText('Paste a channel URL or @handle'), lookedUpChannel.url);
      await user.click(screen.getByRole('button', { name: /^channel$/i }));
    };

    test('opens the settings dialog for a looked-up channel', async () => {
      const user = userEvent.setup();
      mockLookupChannel.mockResolvedValue({ success: true, channel: lookedUpChannel });

      renderSubscriptions();
      await lookUp(user);

      const dialog = await screen.findByTestId('add-channel-settings-dialog');
      expect(dialog).toHaveAttribute('data-mode', 'add');
      expect(screen.getByText('Dialog for New Channel')).toBeInTheDocument();
      expect(mockAddPendingChannel).not.toHaveBeenCalled();
    });

    test('adds the channel to pending with the settings chosen in the dialog', async () => {
      const user = userEvent.setup();
      mockLookupChannel.mockResolvedValue({ success: true, channel: lookedUpChannel });

      renderSubscriptions();
      await lookUp(user);
      await user.click(await screen.findByRole('button', { name: 'Confirm settings' }));

      expect(mockAddPendingChannel).toHaveBeenCalledWith({ ...lookedUpChannel, ...chosenSettings });
      expect(screen.queryByTestId('add-channel-settings-dialog')).not.toBeInTheDocument();
    });

    test('does not add the channel when the settings dialog is cancelled', async () => {
      const user = userEvent.setup();
      mockLookupChannel.mockResolvedValue({ success: true, channel: lookedUpChannel });

      renderSubscriptions();
      await lookUp(user);
      await user.click(await screen.findByRole('button', { name: 'Cancel settings' }));

      expect(mockAddPendingChannel).not.toHaveBeenCalled();
    });

    test('re-adding a pending channel opens it for editing', async () => {
      const user = userEvent.setup();
      mockLookupChannel.mockResolvedValue({ success: true, alreadyPending: true, channel: lookedUpChannel });

      renderSubscriptions();
      await lookUp(user);
      await user.click(await screen.findByRole('button', { name: 'Confirm settings' }));

      expect(mockUpdatePendingChannel).toHaveBeenCalledWith(lookedUpChannel.url, chosenSettings);
      expect(mockAddPendingChannel).not.toHaveBeenCalled();
    });

    test('edits the settings of a pending channel from its row', async () => {
      const user = userEvent.setup();
      useChannelMutations.mockReturnValue({
        pendingAdditions: [lookedUpChannel],
        deletedChannels: [],
        isAddingChannel: false,
        isSaving: false,
        lookupChannel: mockLookupChannel,
        addPendingChannel: mockAddPendingChannel,
        updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      renderSubscriptions();
      await user.click(screen.getByTestId(`edit-${lookedUpChannel.url}`));

      expect(await screen.findByTestId('add-channel-settings-dialog')).toHaveAttribute('data-mode', 'edit');
    });

    test('navigates to imports when Import button clicked', async () => {
      const user = userEvent.setup();

      renderSubscriptions();

      await user.click(screen.getByRole('button', { name: /import/i }));

      expect(mockNavigate).toHaveBeenCalledWith('/subscriptions/imports');
    });
  });

  describe('Channels / Playlists tabs', () => {
    test('pre-selects the playlists tab when navigated with that location state', () => {
      mockLocationState = { tab: 'playlists' };
      renderSubscriptions();

      expect(screen.getByPlaceholderText('Paste a playlist URL')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^playlist$/i })).toBeInTheDocument();
    });

    test('defaults to the channels tab when no location state is present', () => {
      renderSubscriptions();

      expect(screen.getByRole('button', { name: /^channel$/i })).toBeInTheDocument();
      expect(screen.queryByPlaceholderText('Paste a playlist URL')).not.toBeInTheDocument();
    });

    test('switches to the playlist add bar when the Playlists tab is selected', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.click(screen.getByText('Playlists (0)'));

      expect(screen.getByPlaceholderText('Paste a playlist URL')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^playlist$/i })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /import/i })).not.toBeInTheDocument();
    });

    test('opens the playlist dialog seeded with the typed URL', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.click(screen.getByText('Playlists (0)'));
      const input = screen.getByPlaceholderText('Paste a playlist URL');
      await user.type(input, 'https://www.youtube.com/playlist?list=PLabc');
      await user.click(screen.getByRole('button', { name: /^playlist$/i }));

      const dialog = screen.getByTestId('add-playlist-dialog');
      expect(dialog).toHaveAttribute('data-open', 'true');
      expect(dialog).toHaveAttribute('data-initial-url', 'https://www.youtube.com/playlist?list=PLabc');
    });

    test('clears the input when switching tabs', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.type(screen.getByPlaceholderText('Paste a channel URL or @handle'), 'leftover');
      await user.click(screen.getByText('Playlists (0)'));

      expect((screen.getByPlaceholderText('Paste a playlist URL') as HTMLInputElement).value).toBe('');
    });

    test('clears the playlist input after a successful subscribe', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.click(screen.getByText('Playlists (0)'));
      await user.type(screen.getByPlaceholderText('Paste a playlist URL'), 'https://www.youtube.com/playlist?list=PLabc');
      await user.click(screen.getByRole('button', { name: /mock-subscribe/i }));

      expect((screen.getByPlaceholderText('Paste a playlist URL') as HTMLInputElement).value).toBe('');
    });
  });

  describe('Deleting Channels', () => {
    test('shows delete confirmation dialog when delete clicked', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();

      await user.click(screen.getByTestId(`delete-${mockChannels[0].url}`));

      await waitFor(() => {
        expect(screen.getByText('Remove channel?')).toBeInTheDocument();
      });
      expect(screen.getByText(/Removing this channel will stop automatic downloads/)).toBeInTheDocument();
    });

    test('queues channel for deletion when confirmed', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();

      await user.click(screen.getByTestId(`delete-${mockChannels[0].url}`));

      await waitFor(() => {
        expect(screen.getByText('Remove channel?')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /remove/i }));

      expect(mockQueueChannelForDeletion).toHaveBeenCalledWith(mockChannels[0]);
    });

    test('closes dialog when cancel clicked', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();

      await user.click(screen.getByTestId(`delete-${mockChannels[0].url}`));

      await waitFor(() => {
        expect(screen.getByText('Remove channel?')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /cancel/i }));

      await waitFor(() => {
        expect(screen.queryByText('Remove channel?')).not.toBeInTheDocument();
      });
      expect(mockQueueChannelForDeletion).not.toHaveBeenCalled();
    });
  });

  describe('Deleting Playlists', () => {
    const mockPlaylists = [
      { id: 1, playlist_id: 'PL1', title: 'Playlist One' },
      { id: 2, playlist_id: 'PL2', title: 'Playlist Two' },
    ];

    beforeEach(() => {
      mockLocationState = { tab: 'playlists' };
      usePlaylistList.mockReturnValue({
        playlists: mockPlaylists,
        total: 2,
        loading: false,
        error: null,
        refetch: mockRefetchPlaylists,
      });
    });

    test('shows the confirmation dialog when the playlist delete button is clicked', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.click(screen.getByTestId('delete-playlist-PL1'));

      await waitFor(() => {
        expect(screen.getByText('Remove playlist?')).toBeInTheDocument();
      });
      expect(screen.getByText(/existing videos/i)).toBeInTheDocument();
    });

    test('unsubscribes and refreshes the list when confirmed', async () => {
      const user = userEvent.setup();
      mockUnsubscribePlaylist.mockResolvedValue(true);
      renderSubscriptions();

      await user.click(screen.getByTestId('delete-playlist-PL1'));
      await waitFor(() => {
        expect(screen.getByText('Remove playlist?')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /^remove$/i }));

      await waitFor(() => {
        expect(mockUnsubscribePlaylist).toHaveBeenCalledWith('PL1');
      });
      await waitFor(() => {
        expect(mockRefetchPlaylists).toHaveBeenCalled();
      });
    });

    test('does not unsubscribe when cancelled', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.click(screen.getByTestId('delete-playlist-PL1'));
      await waitFor(() => {
        expect(screen.getByText('Remove playlist?')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /cancel/i }));

      await waitFor(() => {
        expect(screen.queryByText('Remove playlist?')).not.toBeInTheDocument();
      });
      expect(mockUnsubscribePlaylist).not.toHaveBeenCalled();
      expect(mockRefetchPlaylists).not.toHaveBeenCalled();
    });

    test('does not refresh the list when unsubscribe fails', async () => {
      const user = userEvent.setup();
      mockUnsubscribePlaylist.mockResolvedValue(false);
      renderSubscriptions();

      await user.click(screen.getByTestId('delete-playlist-PL1'));
      await waitFor(() => {
        expect(screen.getByText('Remove playlist?')).toBeInTheDocument();
      });
      await user.click(screen.getByRole('button', { name: /^remove$/i }));

      await waitFor(() => {
        expect(mockUnsubscribePlaylist).toHaveBeenCalledWith('PL1');
      });
      expect(mockRefetchPlaylists).not.toHaveBeenCalled();
    });
  });

  describe('Pending Changes Management', () => {
    test('displays pending save banner when there are pending additions', () => {
      useChannelMutations.mockReturnValue({
        pendingAdditions: [mockChannels[0]],
        deletedChannels: [],
        isAddingChannel: false,
        isSaving: false,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      renderSubscriptions();
      expect(screen.getByTestId('pending-save-banner')).toBeInTheDocument();
    });

    test('displays save and undo buttons when there are pending changes', () => {
      useChannelMutations.mockReturnValue({
        pendingAdditions: [mockChannels[0]],
        deletedChannels: [],
        isAddingChannel: false,
        isSaving: false,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      renderSubscriptions();
      expect(screen.getByLabelText('Save changes')).toBeInTheDocument();
      expect(screen.getByLabelText('Undo changes')).toBeInTheDocument();
    });

    test('calls saveChanges when save button clicked', async () => {
      const user = userEvent.setup();
      mockSaveChanges.mockResolvedValue({ success: true, message: 'Saved' });

      useChannelMutations.mockReturnValue({
        pendingAdditions: [mockChannels[0]],
        deletedChannels: [],
        isAddingChannel: false,
        isSaving: false,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      renderSubscriptions();

      await user.click(screen.getByLabelText('Save changes'));

      await waitFor(() => {
        expect(mockSaveChanges).toHaveBeenCalled();
      });
    });

    test('calls undoChanges when undo button clicked', async () => {
      const user = userEvent.setup();

      useChannelMutations.mockReturnValue({
        pendingAdditions: [mockChannels[0]],
        deletedChannels: [],
        isAddingChannel: false,
        isSaving: false,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      renderSubscriptions();

      await user.click(screen.getByLabelText('Undo changes'));

      expect(mockUndoChanges).toHaveBeenCalled();
    });

    test('shows success message after save', async () => {
      const user = userEvent.setup();
      mockSaveChanges.mockResolvedValue({
        success: true,
        message: 'Channels updated successfully'
      });

      useChannelMutations.mockReturnValue({
        pendingAdditions: [mockChannels[0]],
        deletedChannels: [],
        isAddingChannel: false,
        isSaving: false,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      renderSubscriptions();

      await user.click(screen.getByLabelText('Save changes'));

      await waitFor(() => {
        expect(screen.getByText('Channels updated successfully')).toBeInTheDocument();
      });
    });

    test('disables save button while saving', () => {
      useChannelMutations.mockReturnValue({
        pendingAdditions: [mockChannels[0]],
        deletedChannels: [],
        isAddingChannel: false,
        isSaving: true,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      renderSubscriptions();
      expect(screen.getByLabelText('Save changes')).toBeDisabled();
    });

    test('marks pending additions with visual indicator', () => {
      const pendingChannel: Channel = {
        url: 'https://www.youtube.com/@pending',
        uploader: 'Pending Channel',
        channel_id: 'UCPEND',
        auto_download_enabled_tabs: 'video',
      };

      useChannelList.mockReturnValue({
        channels: [],
        total: 0,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      useChannelMutations.mockReturnValue({
        pendingAdditions: [pendingChannel],
        deletedChannels: [],
        isAddingChannel: false,
        isSaving: false,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      renderSubscriptions();

      const pendingCard = screen.getByTestId(`channel-row-${pendingChannel.url}`);
      expect(pendingCard).toHaveAttribute('data-pending', 'true');
    });

    test('hides deleted channels from display', () => {
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      useChannelMutations.mockReturnValue({
        pendingAdditions: [],
        deletedChannels: [mockChannels[0].url],
        isAddingChannel: false,
        isSaving: false,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      renderSubscriptions();

      expect(screen.queryByTestId(`channel-row-${mockChannels[0].url}`)).not.toBeInTheDocument();
      expect(screen.getByTestId(`channel-row-${mockChannels[1].url}`)).toBeInTheDocument();
    });
  });

  describe('Sorting', () => {
    test('displays sort button', () => {
      renderSubscriptions();
      expect(screen.getByRole('button', { name: /sort alphabetically/i })).toBeInTheDocument();
    });

    test('toggles sort order when sort button clicked', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      // Initially ascending
      expect(screen.getByRole('button', { name: /sort alphabetically \(A → Z\)/i })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /sort alphabetically/i }));

      // After click, should be descending (resets page to 1)
      await waitFor(() => {
        expect(useChannelList).toHaveBeenCalledWith(
          expect.objectContaining({ sortOrder: 'desc' })
        );
      });
    });
  });

  describe('Searching', () => {
    const searchInput = () => screen.getByLabelText('Search or add a channel');
    const searchTermsRequested = () =>
      useChannelList.mock.calls.map(([params]: [{ searchTerm: string }]) => params.searchTerm);

    test('searches the channel list with the text typed in the add bar', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.type(searchInput(), 'test');

      await waitFor(() => {
        expect(useChannelList).toHaveBeenLastCalledWith(
          expect.objectContaining({ searchTerm: 'test' })
        );
      });
    });

    describe('timing', () => {
      beforeEach(() => {
        jest.useFakeTimers();
      });

      afterEach(() => {
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
      });

      test('waits for a pause in typing before searching', async () => {
        const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
        renderSubscriptions();

        await user.type(searchInput(), 'test');
        expect(searchTermsRequested()).toEqual(expect.not.arrayContaining(['t', 'te', 'tes', 'test']));

        act(() => {
          jest.advanceTimersByTime(300);
        });
        expect(useChannelList).toHaveBeenLastCalledWith(
          expect.objectContaining({ searchTerm: 'test' })
        );
      });

      test('does not search the channel list with a playlist URL', async () => {
        const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
        renderSubscriptions();

        await user.click(screen.getByText('Playlists (0)'));
        await user.type(screen.getByLabelText('Add a new playlist'), 'https://www.youtube.com/playlist?list=PLabc');
        act(() => {
          jest.advanceTimersByTime(1000);
        });

        expect(searchTermsRequested().every((term: string) => term === '')).toBe(true);
      });

      test('holds the search while a channel lookup runs', () => {
        mockLocationState = { addChannelUrl: 'https://www.youtube.com/channel/UCabc' };
        mockLookupChannel.mockReturnValue(new Promise(() => {}));
        useChannelMutations.mockReturnValue({
          ...useChannelMutations(),
          isAddingChannel: true,
        });

        renderSubscriptions();
        act(() => {
          jest.advanceTimersByTime(1000);
        });

        expect(searchInput()).toHaveValue('https://www.youtube.com/channel/UCabc');
        expect(searchTermsRequested().every((term: string) => term === '')).toBe(true);
      });
    });

    test('shows the full list again as soon as the input is cleared', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.type(searchInput(), 'test');
      await waitFor(() => {
        expect(useChannelList).toHaveBeenLastCalledWith(
          expect.objectContaining({ searchTerm: 'test' })
        );
      });

      await user.click(screen.getByRole('button', { name: 'Clear' }));

      await waitFor(() => {
        expect(useChannelList).toHaveBeenLastCalledWith(
          expect.objectContaining({ searchTerm: '' })
        );
      });
    });

    test('resets page to 1 when a search is applied', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.type(searchInput(), 'test');

      await waitFor(() => {
        expect(useChannelList).toHaveBeenLastCalledWith(
          expect.objectContaining({ searchTerm: 'test', page: 1 })
        );
      });
    });

    test('labels the count as matching while a search is active', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });
      renderSubscriptions();

      await user.type(searchInput(), 'test');

      expect(await screen.findByText('Total matching channels: 2')).toBeInTheDocument();
    });

    test('offers no separate filter button on desktop', () => {
      renderSubscriptions();
      expect(screen.queryByRole('button', { name: /filter by channel name/i })).not.toBeInTheDocument();
    });

    test('offers no separate filter button on mobile', () => {
      (useMediaQuery as jest.Mock).mockReturnValue(true);
      renderSubscriptions();
      expect(screen.queryByRole('button', { name: /^filters/i })).not.toBeInTheDocument();
    });

    describe('with no matching channel', () => {
      test('offers to find a typed name on YouTube', async () => {
        const user = userEvent.setup();
        renderSubscriptions();

        await user.type(searchInput(), 'linus tech');

        expect(await screen.findByText('No channels match "linus tech".')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Find on YouTube' }));
        expect(mockNavigate).toHaveBeenCalledWith('/subscriptions/find?q=linus%20tech');
      });

      test('points to the Channel button for a typed @handle', async () => {
        const user = userEvent.setup();
        renderSubscriptions();

        await user.type(searchInput(), '@newchannel');

        expect(await screen.findByText('No channels match "@newchannel".')).toBeInTheDocument();
        expect(screen.getByText('Use the Channel button above to add it.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Find on YouTube' })).not.toBeInTheDocument();
      });

      test('keeps the plain message when nothing is being searched', () => {
        renderSubscriptions();

        expect(screen.getByText('No channels found. Try adjusting your filter.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Find on YouTube' })).not.toBeInTheDocument();
      });
    });
  });

  describe('Folder Filtering', () => {
    test('displays folder filter button', () => {
      renderSubscriptions();
      expect(screen.getByRole('button', { name: /filter or group by folder/i })).toBeInTheDocument();
    });

    test('opens folder menu when folder button clicked', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: ['music', 'news'],
      });

      renderSubscriptions();

      await user.click(screen.getByRole('button', { name: /filter or group by folder/i }));

      await waitFor(() => {
        expect(screen.getByRole('menuitem', { name: /all folders/i })).toBeInTheDocument();
      });
    });

    test('displays available folders in menu', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: ['music', 'news'],
      });

      renderSubscriptions();

      await user.click(screen.getByRole('button', { name: /filter or group by folder/i }));

      await waitFor(() => {
        expect(screen.getByText('__music/')).toBeInTheDocument();
      });
      expect(screen.getByText('__news/')).toBeInTheDocument();
    });

    test('filters by selected folder', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: ['music', 'news'],
      });

      renderSubscriptions();

      await user.click(screen.getByRole('button', { name: /filter or group by folder/i }));
      await user.click(screen.getByText('__music/'));

      await waitFor(() => {
        expect(useChannelList).toHaveBeenCalledWith(
          expect.objectContaining({ subFolder: 'music' })
        );
      });
    });

    test('keeps pending additions visible when a folder filter is active', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: ['music'],
      });
      useChannelMutations.mockReturnValue({
        pendingAdditions: [
          {
            url: 'https://www.youtube.com/@restored',
            uploader: 'Restored Channel',
            channel_id: 'UC_RESTORED',
            sub_folder: '##USE_GLOBAL_DEFAULT##',
          },
        ],
        deletedChannels: [],
        isAddingChannel: false,
        isSaving: false,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      renderSubscriptions();

      await user.click(screen.getByRole('button', { name: /filter or group by folder/i }));
      await user.click(screen.getByText('__music/'));

      await waitFor(() => {
        expect(
          screen.getByTestId('channel-row-https://www.youtube.com/@restored')
        ).toBeInTheDocument();
      });
    });

    test('clears folder filter when "All folders" selected', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: ['music'],
      });

      renderSubscriptions();

      // First select a folder
      await user.click(screen.getByRole('button', { name: /filter or group by folder/i }));
      await user.click(screen.getByText('__music/'));

      // Then clear it
      await user.click(screen.getByRole('button', { name: /filtering by __music\//i }));
      await user.click(screen.getByRole('menuitem', { name: /all folders/i }));

      await waitFor(() => {
        expect(useChannelList).toHaveBeenCalledWith(
          expect.objectContaining({ subFolder: undefined })
        );
      });
    });
  });

  describe('Type filter', () => {
    const lastListParams = () => useChannelList.mock.calls[useChannelList.mock.calls.length - 1][0];

    const withChannels = (overrides = {}) => useChannelList.mockReturnValue({
      channels: mockChannels,
      total: 2,
      totalPages: 1,
      loading: false,
      error: null,
      refetch: mockRefetchChannels,
      subFolders: ['music'],
      ...overrides,
    });

    const withTvFolder = (overrides = {}) => withChannels({ hasTvFolders: true, ...overrides });

    const openFolderMenu = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole('button', { name: /filter or group by folder|filtering by/i }));
    };

    let axiosGetSpy: jest.SpyInstance;

    beforeEach(() => {
      // Only the active-import check is expected; 204 means no import is running.
      axiosGetSpy = jest.spyOn(axios, 'get').mockResolvedValue({ status: 204, data: null });
    });

    afterEach(() => {
      axiosGetSpy.mockRestore();
    });

    test('shows no Type column and no type entries without a TV folder', async () => {
      const user = userEvent.setup();
      withChannels({ hasTvFolders: false });

      renderSubscriptions();

      expect(screen.queryByText('Type')).not.toBeInTheDocument();
      await openFolderMenu(user);
      expect(await screen.findByRole('menuitem', { name: /all folders/i })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'TV shows only' })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Videos only' })).not.toBeInTheDocument();
      expect(lastListParams().layout).toBeUndefined();
    });

    test('makes no folder list or folder layout request of its own', async () => {
      withChannels({ hasTvFolders: false });

      renderSubscriptions();

      await waitFor(() => {
        expect(axiosGetSpy).toHaveBeenCalledWith('/api/subscriptions/imports/active', expect.anything());
      });
      const requestedUrls = axiosGetSpy.mock.calls.map(([url]) => url);
      expect(requestedUrls).not.toContain('/api/channels/subfolders');
      expect(requestedUrls).not.toContain('/api/subfolders/layouts');
    });

    test('keeps the type entries while a type filter is active', async () => {
      const user = userEvent.setup();
      withTvFolder();

      renderSubscriptions();
      await openFolderMenu(user);
      await user.click(screen.getByRole('menuitem', { name: 'Videos only' }));
      withChannels({ hasTvFolders: false });
      await openFolderMenu(user);

      expect(await screen.findByRole('menuitem', { name: 'Videos only' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /all folders/i })).toBeInTheDocument();
    });

    test('shows the Type column and the type entries with a TV folder', async () => {
      const user = userEvent.setup();
      withTvFolder();

      renderSubscriptions();

      expect(screen.getByText('Type')).toBeInTheDocument();
      await openFolderMenu(user);
      expect(await screen.findByRole('menuitem', { name: 'TV shows only' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Videos only' })).toBeInTheDocument();
    });

    test('choosing TV shows only requests layout=tv and clears the folder filter', async () => {
      const user = userEvent.setup();
      withTvFolder();

      renderSubscriptions();
      await openFolderMenu(user);
      await user.click(screen.getByText('__music/'));
      await waitFor(() => {
        expect(lastListParams()).toEqual(expect.objectContaining({ subFolder: 'music' }));
      });

      await openFolderMenu(user);
      await user.click(screen.getByRole('menuitem', { name: 'TV shows only' }));

      await waitFor(() => {
        expect(lastListParams()).toEqual(expect.objectContaining({ layout: 'tv', subFolder: undefined }));
      });
      expect(screen.getByRole('button', { name: 'Filtering by TV shows only' })).toBeInTheDocument();
    });

    test('choosing a folder after a type drops the layout filter', async () => {
      const user = userEvent.setup();
      withTvFolder();

      renderSubscriptions();
      await openFolderMenu(user);
      await user.click(screen.getByRole('menuitem', { name: 'Videos only' }));
      await waitFor(() => {
        expect(lastListParams()).toEqual(expect.objectContaining({ layout: 'videos' }));
      });

      await openFolderMenu(user);
      await user.click(screen.getByText('__music/'));

      await waitFor(() => {
        expect(lastListParams()).toEqual(expect.objectContaining({ subFolder: 'music', layout: undefined }));
      });
    });

    test('lists the type entries in the mobile actions menu', async () => {
      const user = userEvent.setup();
      (useMediaQuery as jest.Mock).mockReturnValue(true);
      withTvFolder();

      renderSubscriptions();
      await user.click(screen.getByRole('button', { name: /actions/i }));
      await user.click(await screen.findByRole('menuitem', { name: 'TV shows only' }));

      await waitFor(() => {
        expect(lastListParams()).toEqual(expect.objectContaining({ layout: 'tv' }));
      });
    });

    test('choosing a type returns to page 1', async () => {
      const user = userEvent.setup();
      withTvFolder({ total: 50, totalPages: 3 });

      renderSubscriptions();
      const [nextButton] = screen.getAllByRole('button', { name: /go to page 2/i });
      await user.click(nextButton);
      await waitFor(() => {
        expect(lastListParams()).toEqual(expect.objectContaining({ page: 2 }));
      });

      await openFolderMenu(user);
      await user.click(screen.getByRole('menuitem', { name: 'TV shows only' }));

      await waitFor(() => {
        expect(lastListParams()).toEqual(expect.objectContaining({ layout: 'tv', page: 1 }));
      });
    });
  });

  describe('Pagination', () => {
    test('displays pagination when multiple pages exist', () => {
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 50,
        totalPages: 3,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();
      expect(screen.getAllByRole('navigation', { name: /pagination/i }).length).toBeGreaterThan(0);
    });

    test('changes page when pagination button clicked', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 50,
        totalPages: 3,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();

      const [nextButton] = screen.getAllByRole('button', { name: /go to page 2/i });
      await user.click(nextButton);

      await waitFor(() => {
        expect(useChannelList).toHaveBeenCalledWith(
          expect.objectContaining({ page: 2 })
        );
      });
    });

    test('adjusts page if current page exceeds total pages', () => {
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 5,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();

      // The component should automatically adjust if page > pageCount
      expect(useChannelList).toHaveBeenCalledWith(
        expect.objectContaining({ page: 1 })
      );
    });
  });

  describe('WebSocket Integration', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.runOnlyPendingTimers();
      jest.useRealTimers();
    });

    test.each(['channelsUpdated', 'connectionRestored'])(
      'refetches channels once after a burst of %s messages',
      (type) => {
        const wsCtx = createMockWebSocketContext();
        renderWithProviders(
          <Subscriptions token={mockToken} />,
          { websocketValue: wsCtx }
        );

        deliverSocketMessage(wsCtx, { type: 'videosUpdated' });
        deliverSocketMessage(wsCtx, { type });
        deliverSocketMessage(wsCtx, { type });
        expect(mockRefetchChannels).not.toHaveBeenCalled();

        act(() => {
          jest.advanceTimersByTime(1000);
        });
        expect(mockRefetchChannels).toHaveBeenCalledTimes(1);
      }
    );

    test('does not refetch when there are pending changes', () => {
      useChannelMutations.mockReturnValue({
        pendingAdditions: [mockChannels[0]],
        deletedChannels: [],
        isAddingChannel: false,
        isSaving: false,
        lookupChannel: mockLookupChannel,
      addPendingChannel: mockAddPendingChannel,
      updatePendingChannel: mockUpdatePendingChannel,
        queueChannelForDeletion: mockQueueChannelForDeletion,
        undoChanges: mockUndoChanges,
        saveChanges: mockSaveChanges,
        hasPendingChanges: true,
      });

      const wsCtx = createMockWebSocketContext();
      renderWithProviders(
        <Subscriptions token={mockToken} />,
        { websocketValue: wsCtx }
      );

      deliverSocketMessage(wsCtx, { type: 'channelsUpdated' });
      deliverSocketMessage(wsCtx, { type: 'connectionRestored' });
      act(() => {
        jest.advanceTimersByTime(1000);
      });

      // Should not refetch when there are pending changes
      expect(mockRefetchChannels).not.toHaveBeenCalled();
    });
  });

  describe('Help Dialog', () => {
    test('opens help dialog when help button clicked', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.click(screen.getByRole('button', { name: /learn how channel downloads work/i }));

      await waitFor(() => {
        expect(screen.getByTestId('help-dialog')).toBeInTheDocument();
      });
    });

    test('closes help dialog when close action triggered', async () => {
      const user = userEvent.setup();
      renderSubscriptions();

      await user.click(screen.getByRole('button', { name: /learn how channel downloads work/i }));

      const helpDialog = await screen.findByTestId('help-dialog');
      await user.click(helpDialog);

      await waitFor(() => {
        expect(screen.queryByTestId('help-dialog')).not.toBeInTheDocument();
      });
    });
  });

  describe('Responsive Behavior', () => {
    test('uses the default persisted page size on initial render', () => {
      renderSubscriptions();

      expect(useChannelList).toHaveBeenCalledWith(
        expect.objectContaining({ pageSize: 16 })
      );
    });
  });

  describe('Edge Cases', () => {
    test('handles null token gracefully', () => {
      renderSubscriptions({ token: null });
      expect(screen.getByText('Channels & Playlists')).toBeInTheDocument();
    });

    test('handles empty subfolder list', () => {
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 2,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: [],
      });

      renderSubscriptions();
      expect(screen.getByText('Channels & Playlists')).toBeInTheDocument();
    });

    test('closes dialog when close button clicked', async () => {
      const user = userEvent.setup();
      mockLookupChannel.mockResolvedValue({
        success: false,
        message: 'Test error'
      });

      renderSubscriptions();

      const input = screen.getByPlaceholderText('Paste a channel URL or @handle');
      await user.type(input, '@test');
      await user.click(screen.getByRole('button', { name: /^channel$/i }));

      await waitFor(() => {
        expect(screen.getByText('Test error')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /close/i }));

      await waitFor(() => {
        expect(screen.queryByText('Test error')).not.toBeInTheDocument();
      });
    });

    test('handles combined filter and folder selection', async () => {
      const user = userEvent.setup();
      useChannelList.mockReturnValue({
        channels: mockChannels,
        total: 10,
        totalPages: 1,
        loading: false,
        error: null,
        refetch: mockRefetchChannels,
        subFolders: ['music'],
      });

      renderSubscriptions();

      // Apply text filter
      await user.type(screen.getByLabelText('Search or add a channel'), 'test');

      // Apply folder filter
      await user.click(screen.getByRole('button', { name: /filter or group by folder/i }));

      await waitFor(() => {
        expect(screen.getByText('__music/')).toBeInTheDocument();
      });

      await user.click(screen.getByText('__music/'));

      await waitFor(() => {
        expect(screen.getByText('Total matching channels: 10')).toBeInTheDocument();
      });
    });
  });

  describe('auto-add handoff via location.state.addChannelUrl', () => {
    beforeEach(() => {
      mockLocationState = { addChannelUrl: 'https://www.youtube.com/channel/UCabc' };
      mockLookupChannel.mockResolvedValue({ success: true });
    });

    afterEach(() => {
      mockLocationState = null;
    });

    test('kicks off the add flow once and clears history state', async () => {
      renderSubscriptions();

      await waitFor(() => {
        expect(mockLookupChannel).toHaveBeenCalledWith('https://www.youtube.com/channel/UCabc');
      });
      expect(mockLookupChannel).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith('/subscriptions', { replace: true });
    });

    test('opens the settings dialog for the handed-off channel', async () => {
      mockLookupChannel.mockResolvedValue({
        success: true,
        channel: { url: 'https://www.youtube.com/channel/UCabc', uploader: 'Handed Off' },
      });

      renderSubscriptions();

      expect(await screen.findByText('Dialog for Handed Off')).toBeInTheDocument();
    });

    test('surfaces the failure dialog when the auto-add fails', async () => {
      mockLookupChannel.mockResolvedValue({ success: false, message: 'Channel already exists' });

      renderSubscriptions();

      expect(await screen.findByText('Channel already exists')).toBeInTheDocument();
    });
  });
});
