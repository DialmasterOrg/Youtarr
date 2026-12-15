import { useLocation } from 'react-router-dom';
import React from 'react';
import { act } from 'react-dom/test-utils';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import ChannelListRow from '../ChannelListRow';
import { Channel } from '../../../../types/Channel';
import { renderWithProviders as renderWithBaseProviders } from '../../../../test-utils';

function CurrentPath() {
  return <output data-testid="current-path">{useLocation().pathname}</output>;
}

function renderWithProviders(ui: React.ReactElement) {
  return renderWithBaseProviders(<>{ui}<CurrentPath /></>);
}

jest.mock('../chips', () => ({
  QualityChip: function MockQualityChip({ videoQuality, globalPreferredResolution }: any) {
    const React = require('react');
    return React.createElement(
      'div',
      {
        'data-testid': 'quality-chip',
        'data-quality': videoQuality,
        'data-global': globalPreferredResolution,
      },
      'Quality'
    );
  },
  SubFolderChip: function MockSubFolderChip({ subFolder }: any) {
    const React = require('react');
    return React.createElement(
      'div',
      {
        'data-testid': 'sub-folder-chip',
      },
      subFolder || 'Default Folder'
    );
  },
  AutoDownloadChips: function MockAutoDownloadChips({ availableTabs, autoDownloadTabs, tabStats }: any) {
    const React = require('react');
    return React.createElement(
      'div',
      {
        'data-testid': 'auto-download-chips',
        'data-available': availableTabs,
        'data-enabled': autoDownloadTabs,
        'data-videos-percent': tabStats?.videos?.percent,
      },
      'Auto'
    );
  },
  DurationFilterChip: function MockDurationFilterChip({ minDuration, maxDuration }: any) {
    const React = require('react');
    if (!minDuration && !maxDuration) return null;
    return React.createElement(
      'div',
      {
        'data-testid': 'duration-filter-chip',
        'data-min': minDuration,
        'data-max': maxDuration,
      },
      'Duration'
    );
  },
  TitleFilterChip: function MockTitleFilterChip({ titleFilterRegex, onRegexClick }: any) {
    const React = require('react');
    if (!titleFilterRegex) return null;
    return React.createElement(
      'button',
      {
        'data-testid': 'title-filter-chip',
        onClick: (e: any) => onRegexClick(e, titleFilterRegex),
      },
      'Title Filter'
    );
  },
  DownloadFormatConfigIndicator: function MockDownloadFormatConfigIndicator({ audioFormat }: any) {
    const React = require('react');
    return React.createElement(
      'div',
      {
        'data-testid': 'download-format-config-indicator',
        'data-audio-format': audioFormat,
      },
      'Format'
    );
  },
  TerminatedChip: function MockTerminatedChip({ terminatedAt }: any) {
    const React = require('react');
    if (!terminatedAt) return null;
    return React.createElement(
      'div',
      {
        'data-testid': 'terminated-chip',
        'data-terminated-at': terminatedAt,
      },
      'Terminated'
    );
  },
  ProtectedChip: function MockProtectedChip({ autoRemovalProtected, keepRecentCount }: any) {
    const React = require('react');
    if (!autoRemovalProtected && !keepRecentCount) return null;
    return React.createElement(
      'div',
      {
        'data-testid': 'protected-chip',
        'data-protected': autoRemovalProtected,
        'data-keep-recent-count': keepRecentCount ?? undefined,
      },
      autoRemovalProtected ? 'Protected (All)' : `Protected (${keepRecentCount})`
    );
  },
  TvChip: function MockTvChip() {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'tv-chip' }, 'TV');
  },
  ShowsChip: function MockShowsChip({ count }: { count: number }) {
    const React = require('react');
    if (!count) return null;
    return React.createElement('div', { 'data-testid': 'shows-chip' }, `${count} shows`);
  },
}));

describe('ChannelListRow', () => {
  const mockChannel: Channel = {
    url: 'https://www.youtube.com/@testchannel',
    uploader: 'Test Channel',
    channel_id: 'UC1234567890',
    auto_download_enabled_tabs: 'video',
    available_tabs: 'video,short,livestream',
    sub_folder: null,
    video_quality: '1080',
    min_duration: null,
    max_duration: null,
    title_filter_regex: null,
  };

  const defaultProps = {
    channel: mockChannel,
    isMobile: false,
    globalPreferredResolution: '1080',
    onDelete: jest.fn(),
    onRegexClick: jest.fn(),
    isPendingAddition: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Rendering', () => {
    test('renders uploader and chips on desktop', () => {
      renderWithProviders(<ChannelListRow {...defaultProps} />);

      expect(screen.getByText('Test Channel')).toBeInTheDocument();
      expect(screen.getByTestId('channel-list-row-UC1234567890')).toBeInTheDocument();
      expect(screen.getByTestId('quality-chip')).toHaveAttribute('data-quality', '1080');
      expect(screen.getByTestId('auto-download-chips')).toHaveAttribute('data-enabled', 'video');
      expect(screen.getByTestId('sub-folder-chip')).toHaveTextContent('Default Folder');
    });

    test('passes the tab download stats to the auto-download chips', () => {
      const channelWithStats = {
        ...mockChannel,
        tab_download_stats: { videos: { total: 449, fetchedAt: null, downloaded: 120, ignored: 0, percent: 26 } },
      };
      renderWithProviders(<ChannelListRow {...defaultProps} channel={channelWithStats} />);

      expect(screen.getByTestId('auto-download-chips')).toHaveAttribute('data-videos-percent', '26');
    });

    test('uses channel url in test id and default thumbnail when channel_id is missing', () => {
      const channelWithoutId = { ...mockChannel, channel_id: undefined };
      renderWithProviders(<ChannelListRow {...defaultProps} channel={channelWithoutId} />);

      expect(screen.getByTestId(`channel-list-row-${mockChannel.url}`)).toBeInTheDocument();

      const img = screen.getByAltText('Test Channel thumbnail');
      expect(img).toHaveAttribute('src', '/images/channelthumb-default.jpg');
    });

    test('hides thumbnail when loading fails', async () => {
      renderWithProviders(<ChannelListRow {...defaultProps} />);

      const img = screen.getByAltText('Test Channel thumbnail');

      act(() => {
        img.dispatchEvent(new Event('error'));
      });

      expect(screen.queryByAltText('Test Channel thumbnail')).not.toBeInTheDocument();
    });

    test('renders ProtectedChip for a fully protected channel', () => {
      const protectedChannel = { ...mockChannel, auto_removal_protected: true };
      renderWithProviders(<ChannelListRow {...defaultProps} channel={protectedChannel} />);

      expect(screen.getByTestId('protected-chip')).toHaveTextContent('Protected (All)');
    });

    test('passes the keep-recent count to ProtectedChip', () => {
      const keepRecentChannel = { ...mockChannel, auto_removal_keep_recent_count: 25 };
      renderWithProviders(<ChannelListRow {...defaultProps} channel={keepRecentChannel} />);

      expect(screen.getByTestId('protected-chip')).toHaveTextContent('Protected (25)');
    });

    test('does not render ProtectedChip without auto-removal settings', () => {
      renderWithProviders(<ChannelListRow {...defaultProps} />);

      expect(screen.queryByTestId('protected-chip')).not.toBeInTheDocument();
    });
  });

  describe('Type column', () => {
    const tvChannel: Channel = { ...mockChannel, layout: 'tv' };

    test('renders no Type column by default', () => {
      renderWithProviders(<ChannelListRow {...defaultProps} channel={tvChannel} />);

      expect(screen.queryByTestId('channel-type-cell')).not.toBeInTheDocument();
      expect(screen.queryByTestId('tv-chip')).not.toBeInTheDocument();
    });

    test('renders TvChip in the Type column for a TV channel', () => {
      renderWithProviders(<ChannelListRow {...defaultProps} channel={tvChannel} showTypeColumn />);

      expect(within(screen.getByTestId('channel-type-cell')).getByTestId('tv-chip')).toBeInTheDocument();
    });

    test('leaves the Type column empty for a channel in a Videos folder', () => {
      renderWithProviders(
        <ChannelListRow {...defaultProps} channel={{ ...mockChannel, layout: 'videos' }} showTypeColumn />
      );

      expect(screen.getByTestId('channel-type-cell')).toBeEmptyDOMElement();
      expect(screen.queryByTestId('tv-chip')).not.toBeInTheDocument();
    });

    test('renders TvChip with the quality and folder chips on mobile', () => {
      renderWithProviders(<ChannelListRow {...defaultProps} isMobile channel={tvChannel} />);

      expect(screen.getByTestId('tv-chip')).toBeInTheDocument();
    });

    test('does not render TvChip on mobile for a channel in a Videos folder', () => {
      renderWithProviders(
        <ChannelListRow {...defaultProps} isMobile channel={{ ...mockChannel, layout: 'videos' }} />
      );

      expect(screen.queryByTestId('tv-chip')).not.toBeInTheDocument();
    });
  });

  describe('Shows chip', () => {
    const showsChannel: Channel = { ...mockChannel, layout: 'tv', titleShows: 2 };

    test('counts a TV channel\'s shows beside its folder on desktop', () => {
      renderWithProviders(<ChannelListRow {...defaultProps} channel={showsChannel} showTypeColumn />);

      expect(screen.getByTestId('shows-chip')).toHaveTextContent('2 shows');
      expect(within(screen.getByTestId('channel-type-cell')).queryByTestId('shows-chip')).not.toBeInTheDocument();
    });

    test('counts a TV channel\'s shows with the quality and folder chips on mobile', () => {
      renderWithProviders(<ChannelListRow {...defaultProps} isMobile channel={showsChannel} />);

      expect(screen.getByTestId('shows-chip')).toHaveTextContent('2 shows');
    });

    test('renders no shows chip for a channel without shows', () => {
      renderWithProviders(<ChannelListRow {...defaultProps} channel={{ ...mockChannel, layout: 'tv' }} showTypeColumn />);

      expect(screen.queryByTestId('shows-chip')).not.toBeInTheDocument();
    });
  });

  describe('Interactions', () => {
    test('navigates to the channel when the header is clicked on desktop', async () => {
      const user = userEvent.setup();

      renderWithProviders(<ChannelListRow {...defaultProps} />);

      await user.click(screen.getByTestId('channel-list-row-UC1234567890'));

      expect(screen.getByTestId('current-path')).toHaveTextContent('/channel/UC1234567890');
    });

    test('does not navigate and shows pending chip when addition is pending', async () => {
      const user = userEvent.setup();

      renderWithProviders(
        <ChannelListRow
          {...defaultProps}
          isPendingAddition={true}
        />
      );

      await user.click(screen.getByTestId('channel-list-row-UC1234567890'));

      expect(screen.getByTestId('current-path')).toHaveTextContent(/^\/$/);
      expect(screen.getByText('Pending addition')).toBeInTheDocument();
    });

    test('opens the settings of a pending addition from its edit button', async () => {
      const user = userEvent.setup();
      const onEditPending = jest.fn();

      renderWithProviders(<ChannelListRow {...defaultProps} isPendingAddition onEditPending={onEditPending} />);

      await user.click(screen.getByRole('button', { name: 'Edit pending channel settings' }));

      expect(onEditPending).toHaveBeenCalledTimes(1);
    });

    test('shows no edit button for a saved channel', () => {
      renderWithProviders(<ChannelListRow {...defaultProps} onEditPending={jest.fn()} />);

      expect(screen.queryByRole('button', { name: 'Edit pending channel settings' })).not.toBeInTheDocument();
    });

    test('calls onDelete when delete button is clicked', async () => {
      const user = userEvent.setup();
      const onDelete = jest.fn();

      renderWithProviders(<ChannelListRow {...defaultProps} onDelete={onDelete} />);

      const deleteButton = screen.getByRole('button', { name: /remove channel/i });
      await user.click(deleteButton);

      expect(onDelete).toHaveBeenCalledTimes(1);
    });

    test('calls onRegexClick when title filter chip is clicked', async () => {
      const user = userEvent.setup();
      const onRegexClick = jest.fn();
      const channelWithFilter = { ...mockChannel, title_filter_regex: '^test' };

      renderWithProviders(
        <ChannelListRow
          {...defaultProps}
          channel={channelWithFilter}
          onRegexClick={onRegexClick}
        />
      );

      await user.click(screen.getByTestId('title-filter-chip'));

      expect(onRegexClick).toHaveBeenCalledTimes(1);
      expect(onRegexClick).toHaveBeenCalledWith(expect.any(Object), '^test');
    });
  });

  describe('Mobile layout', () => {
    test('renders filter chips and handles regex click on mobile', async () => {
      const user = userEvent.setup();
      const onRegexClick = jest.fn();
      const channelWithFilters = {
        ...mockChannel,
        min_duration: 300,
        max_duration: 1200,
        title_filter_regex: 'example',
      };

      renderWithProviders(
        <ChannelListRow
          {...defaultProps}
          channel={channelWithFilters}
          isMobile={true}
          onRegexClick={onRegexClick}
        />
      );

      expect(screen.getByTestId('mobile-filter-chips')).toBeInTheDocument();
      expect(screen.getByTestId('duration-filter-chip')).toHaveAttribute('data-min', '300');

      await user.click(screen.getByTestId('title-filter-chip'));

      expect(onRegexClick).toHaveBeenCalledTimes(1);
    });
  });
});
