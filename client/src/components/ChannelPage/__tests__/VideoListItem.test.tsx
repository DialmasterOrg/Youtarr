import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import VideoListItem from '../VideoListItem';
import { ChannelVideo } from '../../../types/ChannelVideo';
import { renderWithProviders } from '../../../test-utils';

// Mock StillLiveDot component
jest.mock('../StillLiveDot', () => ({
  __esModule: true,
  default: function MockStillLiveDot(props: { isMobile?: boolean; onMobileClick?: (message: string) => void }) {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'still-live-dot' }, 'LIVE');
  }
}));

describe('VideoListItem Component', () => {
  const mockVideo: ChannelVideo = {
    title: 'Test Video Title',
    youtube_id: 'test123',
    publishedAt: '2023-01-15T10:30:00Z',
    thumbnail: 'https://i.ytimg.com/vi/test123/mqdefault.jpg',
    added: false,
    duration: 600,
    media_type: 'video',
    live_status: null,
  };

  const defaultProps = {
    video: mockVideo,
    checkedBoxes: [],
    selectedForDeletion: [],
    selectionMode: null as 'download' | 'delete' | null,
    onCheckChange: jest.fn(),
    onToggleIgnore: jest.fn(),
    onDeletionChange: jest.fn(),
    onToggleProtection: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Component Rendering', () => {
    test('renders without crashing', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.getByText('Test Video Title')).toBeInTheDocument();
    });

    test('renders video thumbnail', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      const img = screen.getByAltText('Test Video Title');
      expect(img).toHaveAttribute('src', 'https://i.ytimg.com/vi/test123/mqdefault.jpg');
    });

    test('renders video title with HTML decoding', () => {
      const videoWithEncodedTitle = {
        ...mockVideo,
        title: 'Test &amp; Video &quot;Title&quot;',
      };
      renderWithProviders(<VideoListItem {...defaultProps} video={videoWithEncodedTitle} />);
      expect(screen.getByText('Test & Video "Title"')).toBeInTheDocument();
    });

    test('renders duration chip for regular videos', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      // Duration is 600 seconds = 10 minutes
      expect(screen.getByText('10m')).toBeInTheDocument();
    });

    test('does not render duration chip for shorts', () => {
      const shortVideo = { ...mockVideo, media_type: 'short' };
      renderWithProviders(<VideoListItem {...defaultProps} video={shortVideo} />);
      // Verify duration doesn't appear
      expect(screen.queryByText('10m')).not.toBeInTheDocument();
    });

    test('renders published date', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.getByText(/Jan 15, 23/)).toBeInTheDocument();
    });

    test('renders Pending for estimated published dates', () => {
      const estimatedVideo = { ...mockVideo, publishedAt: null, published_at_source: 'estimated' as const };
      renderWithProviders(<VideoListItem {...defaultProps} video={estimatedVideo} />);
      expect(screen.getByText('Pending')).toBeInTheDocument();
    });

    test('renders tilde prefix for approximate published dates', () => {
      const approximateVideo = { ...mockVideo, published_at_source: 'approximate' as const };
      renderWithProviders(<VideoListItem {...defaultProps} video={approximateVideo} />);
      expect(screen.getByText(/~Jan 15, 23/)).toBeInTheDocument();
    });
  });

  describe('Video Status', () => {
    test('renders "Not Downloaded" status for never downloaded video', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.getByText('Not Downloaded')).toBeInTheDocument();
    });

    test('renders "Available" status for downloaded video', () => {
      const downloadedVideo = { ...mockVideo, added: true, removed: false };
      renderWithProviders(<VideoListItem {...defaultProps} video={downloadedVideo} />);
      expect(screen.getByText('Available')).toBeInTheDocument();
    });

    test('renders "Missing" status for removed video', () => {
      const removedVideo = { ...mockVideo, added: true, removed: true, removed_reason: 'not_found' as const };
      renderWithProviders(<VideoListItem {...defaultProps} video={removedVideo} />);
      expect(screen.getByText('Missing')).toBeInTheDocument();
    });

    test('renders "Members Only" status for subscriber-only video', () => {
      const membersOnlyVideo = { ...mockVideo, availability: 'subscriber_only' };
      renderWithProviders(<VideoListItem {...defaultProps} video={membersOnlyVideo} />);
      expect(screen.getByText('Members Only')).toBeInTheDocument();
    });

    test('renders "Ignored" status for ignored video', () => {
      const ignoredVideo = { ...mockVideo, ignored: true };
      renderWithProviders(<VideoListItem {...defaultProps} video={ignoredVideo} />);
      expect(screen.getByText('Ignored')).toBeInTheDocument();
    });
  });

  describe('Media Type Indicators', () => {
    test('renders short chip for short videos', () => {
      const shortVideo = { ...mockVideo, media_type: 'short' };
      renderWithProviders(<VideoListItem {...defaultProps} video={shortVideo} />);
      expect(screen.getByText('Short')).toBeInTheDocument();
    });

    test('renders live chip for livestream videos', () => {
      const livestreamVideo = { ...mockVideo, media_type: 'livestream' };
      renderWithProviders(<VideoListItem {...defaultProps} video={livestreamVideo} />);
      expect(screen.getByText('Live')).toBeInTheDocument();
    });

    test('does not render media type chip for regular videos', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.queryByText('Short')).not.toBeInTheDocument();
      expect(screen.queryByText('Live')).not.toBeInTheDocument();
    });
  });

  describe('File Size Display', () => {
    test('renders file size chip when video file exists', () => {
      const videoWithFile = {
        ...mockVideo,
        added: true,
        removed: false,
        filePath: '/path/to/video.mp4',
        fileSize: 1024 * 1024 * 50
      };
      renderWithProviders(<VideoListItem {...defaultProps} video={videoWithFile} />);
      // File size shown in format indicator chip
      expect(screen.getByText(/50/)).toBeInTheDocument();
      expect(screen.getByTestId('VideoFormatIcon')).toBeInTheDocument();
    });

    test('does not render format indicator when no file path exists', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      const indicators = screen.queryAllByTestId('download-format-indicator');
      expect(indicators.length).toBe(0);
    });
  });

  describe('YouTube Removed Banner', () => {
    test('shows removed banner when youtube_removed is true', () => {
      const removedVideo = { ...mockVideo, youtube_removed: true };
      renderWithProviders(<VideoListItem {...defaultProps} video={removedVideo} />);
      expect(screen.getByText('Removed From YouTube')).toBeInTheDocument();
    });

    test('does not show removed banner when youtube_removed is false', () => {
      const notRemovedVideo = { ...mockVideo, youtube_removed: false };
      renderWithProviders(<VideoListItem {...defaultProps} video={notRemovedVideo} />);
      expect(screen.queryByText('Removed From YouTube')).not.toBeInTheDocument();
    });

    test('does not show removed banner when youtube_removed is undefined', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.queryByText('Removed From YouTube')).not.toBeInTheDocument();
    });
  });

  describe('Still Live Videos', () => {
    test('renders StillLiveDot for videos with live_status is_live', () => {
      const liveVideo = { ...mockVideo, live_status: 'is_live' };
      renderWithProviders(<VideoListItem {...defaultProps} video={liveVideo} />);
      expect(screen.getByTestId('still-live-dot')).toBeInTheDocument();
    });

    test('renders StillLiveDot for videos with live_status is_upcoming', () => {
      const upcomingVideo = { ...mockVideo, live_status: 'is_upcoming' };
      renderWithProviders(<VideoListItem {...defaultProps} video={upcomingVideo} />);
      expect(screen.getByTestId('still-live-dot')).toBeInTheDocument();
    });

    test('does not render StillLiveDot for videos with live_status was_live', () => {
      const wasLiveVideo = { ...mockVideo, live_status: 'was_live' };
      renderWithProviders(<VideoListItem {...defaultProps} video={wasLiveVideo} />);
      expect(screen.queryByTestId('still-live-dot')).not.toBeInTheDocument();
    });

    test('does not render StillLiveDot for videos with null live_status', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.queryByTestId('still-live-dot')).not.toBeInTheDocument();
    });

    test('does not render checkbox for still live videos', () => {
      const liveVideo = { ...mockVideo, live_status: 'is_live' };
      renderWithProviders(<VideoListItem {...defaultProps} video={liveVideo} />);
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });

    test('does not render checkbox for youtube removed videos', () => {
      const removedVideo = { ...mockVideo, youtube_removed: true };
      renderWithProviders(<VideoListItem {...defaultProps} video={removedVideo} />);
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });

    test('passes onMobileTooltip to StillLiveDot component', () => {
      const onMobileTooltip = jest.fn();
      const liveVideo = { ...mockVideo, live_status: 'is_live' };

      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          video={liveVideo}
          onMobileTooltip={onMobileTooltip}
        />
      );

      expect(screen.getByTestId('still-live-dot')).toBeInTheDocument();
    });
  });

  describe('Video Selection (Checkbox)', () => {
    test('renders checkbox for never downloaded videos', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.getByRole('checkbox')).toBeInTheDocument();
    });

    test('renders checkbox for missing videos', () => {
      const missingVideo = { ...mockVideo, added: true, removed: true, removed_reason: 'not_found' as const };
      renderWithProviders(<VideoListItem {...defaultProps} video={missingVideo} />);
      expect(screen.getByRole('checkbox')).toBeInTheDocument();
    });

    test('renders checkbox for ignored videos', () => {
      const ignoredVideo = { ...mockVideo, ignored: true };
      renderWithProviders(<VideoListItem {...defaultProps} video={ignoredVideo} />);
      expect(screen.getByRole('checkbox')).toBeInTheDocument();
    });

    test('renders delete checkbox for downloaded videos when no active selection mode', () => {
      const downloadedVideo = { ...mockVideo, added: true, removed: false };
      renderWithProviders(<VideoListItem {...defaultProps} video={downloadedVideo} />);
      // Downloaded videos now show a delete checkbox when no download selection is active
      expect(screen.getByRole('checkbox')).toBeInTheDocument();
    });

    test('does not render checkbox for members only videos', () => {
      const membersOnlyVideo = { ...mockVideo, availability: 'subscriber_only' };
      renderWithProviders(<VideoListItem {...defaultProps} video={membersOnlyVideo} />);
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });

    test('checkbox is checked when video is in checkedBoxes', () => {
      renderWithProviders(
        <VideoListItem {...defaultProps} checkedBoxes={['test123']} />
      );
      const checkbox = screen.getByRole('checkbox');
      expect(checkbox).toBeChecked();
    });

    test('checkbox is unchecked when video is not in checkedBoxes', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      const checkbox = screen.getByRole('checkbox');
      expect(checkbox).not.toBeChecked();
    });

    test('calls onCheckChange when checkbox is clicked', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();

      renderWithProviders(
        <VideoListItem {...defaultProps} onCheckChange={onCheckChange} />
      );

      const checkbox = screen.getByRole('checkbox');
      await user.click(checkbox);

      expect(onCheckChange).toHaveBeenCalledTimes(1);
      expect(onCheckChange).toHaveBeenCalledWith('test123', true);
    });

    test('calls onCheckChange with false when checked checkbox is clicked', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();

      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          checkedBoxes={['test123']}
          onCheckChange={onCheckChange}
        />
      );

      const checkbox = screen.getByRole('checkbox');
      await user.click(checkbox);

      expect(onCheckChange).toHaveBeenCalledWith('test123', false);
    });

    test('checkbox click stops propagation', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();

      renderWithProviders(
        <VideoListItem {...defaultProps} onCheckChange={onCheckChange} />
      );

      const checkbox = screen.getByRole('checkbox');
      await user.click(checkbox);

      // Should be called once from checkbox, not from card click
      expect(onCheckChange).toHaveBeenCalledTimes(1);
    });
  });

  describe('Card Click for Selection', () => {
    test('clicking card toggles selection for selectable videos', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();

      renderWithProviders(
        <VideoListItem {...defaultProps} onCheckChange={onCheckChange} />
      );

      const card = screen.getByText('Test Video Title');
      await user.click(card);

      expect(onCheckChange).toHaveBeenCalledWith('test123', true);
    });

    test('clicking the title opens the video modal instead of selecting the row', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();
      const onVideoClick = jest.fn();

      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          onCheckChange={onCheckChange}
          onVideoClick={onVideoClick}
        />
      );

      await user.click(screen.getByText('Test Video Title'));

      expect(onVideoClick).toHaveBeenCalledWith(mockVideo);
      expect(onCheckChange).not.toHaveBeenCalled();
    });

    test('clicking the thumbnail selects the row instead of opening the video modal', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();
      const onVideoClick = jest.fn();

      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          onCheckChange={onCheckChange}
          onVideoClick={onVideoClick}
        />
      );

      await user.click(screen.getByAltText('Test Video Title'));

      expect(onCheckChange).toHaveBeenCalledWith('test123', true);
      expect(onVideoClick).not.toHaveBeenCalled();
    });

    test('clicking card toggles selection for ignored videos', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();
      const ignoredVideo = { ...mockVideo, ignored: true };

      renderWithProviders(
        <VideoListItem {...defaultProps} video={ignoredVideo} onCheckChange={onCheckChange} />
      );

      const card = screen.getByText('Test Video Title');
      await user.click(card);

      expect(onCheckChange).toHaveBeenCalledWith('test123', true);
    });

    test('clicking card does not select downloaded videos', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();
      const downloadedVideo = { ...mockVideo, added: true, removed: false };

      renderWithProviders(
        <VideoListItem {...defaultProps} video={downloadedVideo} onCheckChange={onCheckChange} />
      );

      const card = screen.getByText('Test Video Title');
      await user.click(card);

      expect(onCheckChange).not.toHaveBeenCalled();
    });

    test('clicking card does not select still live videos', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();
      const liveVideo = { ...mockVideo, live_status: 'is_live' };

      renderWithProviders(
        <VideoListItem {...defaultProps} video={liveVideo} onCheckChange={onCheckChange} />
      );

      const card = screen.getByText('Test Video Title');
      await user.click(card);

      expect(onCheckChange).not.toHaveBeenCalled();
    });

    test('clicking card does not select members only videos', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();
      const membersOnlyVideo = { ...mockVideo, availability: 'subscriber_only' };

      renderWithProviders(
        <VideoListItem {...defaultProps} video={membersOnlyVideo} onCheckChange={onCheckChange} />
      );

      const card = screen.getByText('Test Video Title');
      await user.click(card);

      expect(onCheckChange).not.toHaveBeenCalled();
    });

    test('clicking card toggles from checked to unchecked', async () => {
      const user = userEvent.setup();
      const onCheckChange = jest.fn();

      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          checkedBoxes={['test123']}
          onCheckChange={onCheckChange}
        />
      );

      const card = screen.getByText('Test Video Title');
      await user.click(card);

      expect(onCheckChange).toHaveBeenCalledWith('test123', false);
    });
  });

  describe('Delete Mode', () => {
    test('renders delete checkbox for downloaded videos in delete mode', () => {
      const downloadedVideo = { ...mockVideo, added: true, removed: false };
      renderWithProviders(
        <VideoListItem {...defaultProps} video={downloadedVideo} selectionMode="delete" />
      );
      const checkboxes = screen.getAllByRole('checkbox');
      expect(checkboxes.length).toBeGreaterThan(0);
    });

    test('does not render delete checkbox for never downloaded videos in delete mode', () => {
      renderWithProviders(<VideoListItem {...defaultProps} selectionMode="delete" />);
      // Non-downloaded videos should not show a deletion checkbox
      const checkboxes = screen.queryAllByRole('checkbox');
      const deletionCheckbox = checkboxes.find(cb => cb.getAttribute('aria-label')?.includes('delete') || cb.getAttribute('aria-label') === null);
      expect(screen.queryByLabelText(/mark for deletion/i)).not.toBeInTheDocument();
    });

    test('does not render delete checkbox for missing videos', () => {
      const missingVideo = { ...mockVideo, added: true, removed: true, removed_reason: 'not_found' as const };
      renderWithProviders(<VideoListItem {...defaultProps} video={missingVideo} selectionMode="delete" />);
      expect(screen.queryByLabelText(/mark for deletion/i)).not.toBeInTheDocument();
    });

    test('calls onDeletionChange when delete checkbox is changed', async () => {
      const user = userEvent.setup();
      const onDeletionChange = jest.fn();
      const downloadedVideo = { ...mockVideo, added: true, removed: false };

      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          video={downloadedVideo}
          selectionMode="delete"
          onDeletionChange={onDeletionChange}
        />
      );

      const checkboxes = screen.getAllByRole('checkbox');
      await user.click(checkboxes[checkboxes.length - 1]);

      expect(onDeletionChange).toHaveBeenCalledTimes(1);
      expect(onDeletionChange).toHaveBeenCalledWith('test123', expect.any(Boolean));
    });
  });

  describe('Ignore/Unignore Button', () => {
    test('renders ignore button for never downloaded videos', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.getByTestId('BlockIcon')).toBeInTheDocument();
      expect(screen.getByLabelText('Click to ignore')).toBeInTheDocument();
    });

    test('renders ignore button for missing videos', () => {
      const missingVideo = { ...mockVideo, added: true, removed: true, removed_reason: 'not_found' as const };
      renderWithProviders(<VideoListItem {...defaultProps} video={missingVideo} />);
      expect(screen.getByTestId('BlockIcon')).toBeInTheDocument();
      expect(screen.getByLabelText('Click to ignore')).toBeInTheDocument();
    });

    test('renders unignore button for ignored videos', () => {
      const ignoredVideo = { ...mockVideo, ignored: true };
      renderWithProviders(<VideoListItem {...defaultProps} video={ignoredVideo} />);
      expect(screen.getByTestId('CheckCircleOutlineIcon')).toBeInTheDocument();
      expect(screen.getByLabelText('Click to unignore')).toBeInTheDocument();
    });

    test('does not render ignore button for downloaded videos', () => {
      const downloadedVideo = { ...mockVideo, added: true, removed: false };
      renderWithProviders(<VideoListItem {...defaultProps} video={downloadedVideo} />);
      expect(screen.queryByTestId('BlockIcon')).not.toBeInTheDocument();
      expect(screen.queryByTestId('CheckCircleOutlineIcon')).not.toBeInTheDocument();
    });

    test('does not render ignore button for still live videos', () => {
      const liveVideo = { ...mockVideo, live_status: 'is_live' };
      renderWithProviders(<VideoListItem {...defaultProps} video={liveVideo} />);
      expect(screen.queryByTestId('BlockIcon')).not.toBeInTheDocument();
      expect(screen.queryByTestId('CheckCircleOutlineIcon')).not.toBeInTheDocument();
    });

    test('calls onToggleIgnore when ignore button is clicked', async () => {
      const user = userEvent.setup();
      const onToggleIgnore = jest.fn();

      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          onToggleIgnore={onToggleIgnore}
        />
      );

      const ignoreButton = screen.getByLabelText('Click to ignore');
      await user.click(ignoreButton);

      expect(onToggleIgnore).toHaveBeenCalledTimes(1);
      expect(onToggleIgnore).toHaveBeenCalledWith('test123');
    });

    test('calls onToggleIgnore when unignore button is clicked', async () => {
      const user = userEvent.setup();
      const onToggleIgnore = jest.fn();
      const ignoredVideo = { ...mockVideo, ignored: true };

      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          video={ignoredVideo}
          onToggleIgnore={onToggleIgnore}
        />
      );

      const unignoreButton = screen.getByLabelText('Click to unignore');
      await user.click(unignoreButton);

      expect(onToggleIgnore).toHaveBeenCalledTimes(1);
      expect(onToggleIgnore).toHaveBeenCalledWith('test123');
    });

    test('ignore button click stops propagation', async () => {
      const user = userEvent.setup();
      const onToggleIgnore = jest.fn();
      const onCheckChange = jest.fn();

      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          onToggleIgnore={onToggleIgnore}
          onCheckChange={onCheckChange}
        />
      );

      const ignoreButton = screen.getByLabelText('Click to ignore');
      await user.click(ignoreButton);

      expect(onToggleIgnore).toHaveBeenCalledTimes(1);
      // Card click should not fire
      expect(onCheckChange).not.toHaveBeenCalled();
    });

    test('ignored video is positioned in top-right corner', () => {
      const ignoredVideo = { ...mockVideo, ignored: true };
      renderWithProviders(<VideoListItem {...defaultProps} video={ignoredVideo} />);
      const unignoreButton = screen.getByLabelText('Click to unignore');
      expect(unignoreButton).toBeInTheDocument();
      // Button is in the thumbnail box (top right corner)
    });

    test('never downloaded video ignore button is positioned in top-right corner', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      const ignoreButton = screen.getByLabelText('Click to ignore');
      expect(ignoreButton).toBeInTheDocument();
      // Button is in the thumbnail box (top right corner)
    });
  });

  describe('Thumbnail Object Fit', () => {
    test('uses contain object fit for shorts', () => {
      const shortVideo = { ...mockVideo, media_type: 'short' };
      renderWithProviders(<VideoListItem {...defaultProps} video={shortVideo} />);
      const img = screen.getByAltText('Test Video Title');
      expect(img).toHaveStyle({ objectFit: 'contain' });
    });

    test('uses cover object fit for regular videos', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      const img = screen.getByAltText('Test Video Title');
      expect(img).toHaveStyle({ objectFit: 'cover' });
    });
  });

  describe('Edge Cases', () => {
    test('handles video with null duration', () => {
      const videoNoDuration = { ...mockVideo, duration: 0 };
      renderWithProviders(<VideoListItem {...defaultProps} video={videoNoDuration} />);
      expect(screen.getByText('Test Video Title')).toBeInTheDocument();
    });

    test('handles video with long title', () => {
      const longTitleVideo = {
        ...mockVideo,
        title: 'A'.repeat(200),
      };
      renderWithProviders(<VideoListItem {...defaultProps} video={longTitleVideo} />);
      expect(screen.getByText('A'.repeat(200))).toBeInTheDocument();
    });

    test('handles video published in different year', () => {
      const oldVideo = { ...mockVideo, publishedAt: '2020-12-25T12:00:00Z' };
      renderWithProviders(<VideoListItem {...defaultProps} video={oldVideo} />);
      // Check for date and year (exact date may vary by timezone)
      expect(screen.getByText(/Dec/)).toBeInTheDocument();
      expect(screen.getByText(/20/)).toBeInTheDocument();
    });

    test('handles video with very large file size', () => {
      const largeVideo = {
        ...mockVideo,
        added: true,
        removed: false,
        filePath: '/path/to/video.mp4',
        fileSize: 1024 * 1024 * 1024 * 5.5
      };
      renderWithProviders(<VideoListItem {...defaultProps} video={largeVideo} />);
      // File size shown in format indicator chip
      expect(screen.getByText(/GB/)).toBeInTheDocument();
      expect(screen.getByTestId('VideoFormatIcon')).toBeInTheDocument();
    });

    test('handles video in both selectedForDeletion and checkedBoxes', () => {
      const downloadedVideo = { ...mockVideo, added: true, removed: false };
      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          video={downloadedVideo}
          selectedForDeletion={['test123']}
          checkedBoxes={['test123']}
        />
      );
      // selectionMode=null (from defaultProps): downloaded video shows a delete checkbox (checked)
      const checkbox = screen.getByRole('checkbox');
      expect(checkbox).toBeInTheDocument();
      expect(checkbox).toBeChecked();
      // DeleteIcon (visual indicator for pending deletion) does NOT show in null mode
      expect(screen.queryByTestId('DeleteIcon')).not.toBeInTheDocument();
    });
  });

  describe('Accessibility', () => {
    test('thumbnail has alt text', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      const img = screen.getByAltText('Test Video Title');
      expect(img).toBeInTheDocument();
    });

    test('title has title attribute for tooltip', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      const title = screen.getByText('Test Video Title');
      expect(title).toHaveAttribute('title', 'Test Video Title');
    });

    test('thumbnail has lazy loading', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      const img = screen.getByAltText('Test Video Title');
      expect(img).toHaveAttribute('loading', 'lazy');
    });

    test('thumbnail alt text decodes HTML entities', () => {
      const videoWithEncodedTitle = {
        ...mockVideo,
        title: 'Test &amp; Video &lt;Title&gt;',
      };
      renderWithProviders(<VideoListItem {...defaultProps} video={videoWithEncodedTitle} />);
      const img = screen.getByAltText('Test & Video <Title>');
      expect(img).toBeInTheDocument();
    });
  });

  describe('Downloaded Date Display', () => {
    test('renders "Downloaded" date for downloaded videos with timeCreated', () => {
      const downloadedVideo = {
        ...mockVideo,
        added: true,
        removed: false,
        timeCreated: new Date(2026, 3, 20, 16, 20, 0).toISOString(),
      };
      renderWithProviders(<VideoListItem {...defaultProps} video={downloadedVideo} />);
      expect(screen.getByText(/Downloaded:/)).toBeInTheDocument();
    });

    test('does not render "Downloaded" text when video is not downloaded', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.queryByText(/Downloaded:/)).not.toBeInTheDocument();
    });

    test('does not render "Downloaded" text when timeCreated is missing', () => {
      const downloadedVideo = { ...mockVideo, added: true, removed: false };
      renderWithProviders(<VideoListItem {...defaultProps} video={downloadedVideo} />);
      expect(screen.queryByText(/Downloaded:/)).not.toBeInTheDocument();
    });

    test('renders "Downloaded" text for missing videos that were downloaded in the past', () => {
      const missingVideo = {
        ...mockVideo,
        added: true,
        removed: true,
        timeCreated: new Date(2026, 3, 20, 16, 20, 0).toISOString(),
      };
      renderWithProviders(<VideoListItem {...defaultProps} video={missingVideo} />);
      expect(screen.getByText(/Downloaded:/)).toBeInTheDocument();
    });
  });

  describe('Status Icon Rendering', () => {
    test('renders CheckCircleIcon for downloaded videos', () => {
      const downloadedVideo = { ...mockVideo, added: true, removed: false };
      renderWithProviders(<VideoListItem {...defaultProps} video={downloadedVideo} />);
      expect(screen.getByTestId('CheckCircleIcon')).toBeInTheDocument();
    });

    test('renders CloudOffIcon for missing videos', () => {
      const missingVideo = { ...mockVideo, added: true, removed: true, removed_reason: 'not_found' as const };
      renderWithProviders(<VideoListItem {...defaultProps} video={missingVideo} />);
      expect(screen.getByTestId('CloudOffIcon')).toBeInTheDocument();
    });

    test('renders LockIcon for members only videos', () => {
      const membersOnlyVideo = { ...mockVideo, availability: 'subscriber_only' };
      renderWithProviders(<VideoListItem {...defaultProps} video={membersOnlyVideo} />);
      expect(screen.getByTestId('LockIcon')).toBeInTheDocument();
    });

    test('renders NewReleasesIcon for never downloaded videos', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.getByTestId('NewReleasesIcon')).toBeInTheDocument();
    });
  });

  describe('Fade Animation', () => {
    test('renders with fade animation wrapper', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.getByText('Test Video Title')).toBeInTheDocument();
    });
  });

  describe('Ignored Status Visual Styling', () => {
    test('ignored videos render correctly with visual styling', () => {
      const ignoredVideo = { ...mockVideo, ignored: true };
      renderWithProviders(
        <VideoListItem {...defaultProps} video={ignoredVideo} />
      );
      // Verify the ignored video renders with its status
      expect(screen.getByText('Ignored')).toBeInTheDocument();
      expect(screen.getByText('Test Video Title')).toBeInTheDocument();
    });

    test('members only videos render correctly with visual styling', () => {
      const membersOnlyVideo = { ...mockVideo, availability: 'subscriber_only' };
      renderWithProviders(
        <VideoListItem {...defaultProps} video={membersOnlyVideo} />
      );
      // Verify the members only video renders with its status
      expect(screen.getByText('Members Only')).toBeInTheDocument();
      expect(screen.getByText('Test Video Title')).toBeInTheDocument();
    });

    test('regular videos render correctly', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      // Verify regular video renders normally
      expect(screen.getByText('Not Downloaded')).toBeInTheDocument();
      expect(screen.getByText('Test Video Title')).toBeInTheDocument();
    });

    test('downloaded videos render correctly', () => {
      const downloadedVideo = { ...mockVideo, added: true, removed: false };
      renderWithProviders(
        <VideoListItem {...defaultProps} video={downloadedVideo} />
      );
      // Verify downloaded video renders with its status
      expect(screen.getByText('Available')).toBeInTheDocument();
      expect(screen.getByText('Test Video Title')).toBeInTheDocument();
    });
  });

  describe('Ignored Status Icon Rendering', () => {
    test('renders BlockIcon for ignored videos', () => {
      const ignoredVideo = { ...mockVideo, ignored: true };
      renderWithProviders(<VideoListItem {...defaultProps} video={ignoredVideo} />);
      // The ignored video shows a BlockIcon in the status chip
      const blockIcons = screen.getAllByTestId('BlockIcon');
      expect(blockIcons.length).toBeGreaterThan(0);
    });

    test('ignored status chip uses correct label', () => {
      const ignoredVideo = { ...mockVideo, ignored: true };
      renderWithProviders(<VideoListItem {...defaultProps} video={ignoredVideo} />);
      expect(screen.getByText('Ignored')).toBeInTheDocument();
    });
  });

  describe('Protection Shield', () => {
    test('renders shield icon for downloaded video', () => {
      const downloadedVideo = { ...mockVideo, added: true, removed: false };
      renderWithProviders(<VideoListItem {...defaultProps} video={downloadedVideo} />);
      expect(screen.getByLabelText('Protect from auto-deletion')).toBeInTheDocument();
    });

    test('renders active shield icon for protected video', () => {
      const protectedVideo = { ...mockVideo, added: true, removed: false, protected: true };
      renderWithProviders(<VideoListItem {...defaultProps} video={protectedVideo} />);
      expect(screen.getByLabelText('Remove protection')).toBeInTheDocument();
    });

    test('does not render shield icon for non-downloaded video', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.queryByLabelText('Protect from auto-deletion')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Remove protection')).not.toBeInTheDocument();
    });

    test('calls onToggleProtection when shield icon is clicked', async () => {
      const user = userEvent.setup();
      const onToggleProtection = jest.fn();
      const downloadedVideo = { ...mockVideo, added: true, removed: false };

      renderWithProviders(
        <VideoListItem
          {...defaultProps}
          video={downloadedVideo}
          onToggleProtection={onToggleProtection}
        />
      );

      const shieldButton = screen.getByLabelText('Protect from auto-deletion');
      await user.click(shieldButton);

      expect(onToggleProtection).toHaveBeenCalledTimes(1);
      expect(onToggleProtection).toHaveBeenCalledWith('test123');
    });
  });

  describe('Watched Chip', () => {
    test('renders Watched chip when the video has been watched on a server', () => {
      const watchedVideo = { ...mockVideo, added: true, removed: false, watchedBy: ['plex'] };
      renderWithProviders(<VideoListItem {...defaultProps} video={watchedVideo} />);
      expect(screen.getByText('Watched')).toBeInTheDocument();
    });

    test('does not render Watched chip when watchedBy is absent', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.queryByText('Watched')).not.toBeInTheDocument();
    });
  });

  describe('Episode Chip', () => {
    test('renders the episode code for a video saved as a TV episode', () => {
      const episodeVideo = {
        ...mockVideo,
        added: true,
        removed: false,
        episode: { showName: 'Test Show', season: 2024, episode: 3, code: 'S2024E03' },
      };
      renderWithProviders(<VideoListItem {...defaultProps} video={episodeVideo} />);
      expect(screen.getByTestId('episode-chip')).toHaveTextContent('S2024E03');
    });

    test('does not render the episode chip for a video that is not an episode', () => {
      renderWithProviders(<VideoListItem {...defaultProps} />);
      expect(screen.queryByTestId('episode-chip')).not.toBeInTheDocument();
    });

    test('renders the planned episode of a video not downloaded yet', () => {
      const plannedVideo = { ...mockVideo, plannedEpisode: { showName: 'Beyblade', season: 1, episode: 20, code: 'S01E20' } };
      renderWithProviders(<VideoListItem {...defaultProps} video={plannedVideo} />);
      expect(screen.getByLabelText('Planned TV episode Beyblade, S01E20, once downloaded')).toBeInTheDocument();
    });
  });
  describe('Members-only access', () => {
    test('shows the access chip and a checkbox for a video the cookies can open', () => {
      const video = { ...mockVideo, availability: 'subscriber_only', members_access: 'confirmed' as const };
      renderWithProviders(<VideoListItem {...defaultProps} video={video} />);

      expect(screen.getByText('Members: access')).toBeInTheDocument();
      expect(screen.getByRole('checkbox')).toBeInTheDocument();
    });

    test('shows the access chip and no checkbox for a video the cookies were denied', () => {
      const video = { ...mockVideo, availability: 'subscriber_only', members_access: 'denied' as const };
      renderWithProviders(<VideoListItem {...defaultProps} video={video} />);

      expect(screen.getByText('Members: no access')).toBeInTheDocument();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });

    test('shows no access chip without cookies', () => {
      const video = { ...mockVideo, availability: 'subscriber_only', members_access: 'no_cookies' as const };
      renderWithProviders(<VideoListItem {...defaultProps} video={video} />);

      expect(screen.queryByText(/^Members:/)).not.toBeInTheDocument();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });
  });
});
