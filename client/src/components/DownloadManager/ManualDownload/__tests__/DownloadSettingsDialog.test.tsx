import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import DownloadSettingsDialog from '../DownloadSettingsDialog';

// Without a token the real hook lists no folders; the TV tests need one to choose.
let mockSubfolders: string[] = [];
jest.mock('../../../../hooks/useSubfolders', () => ({
  useSubfolders: () => ({
    subfolders: mockSubfolders,
    tvSubfolders: [],
    loading: false,
    error: null,
    refetch: () => Promise.resolve(),
    createSubfolder: () => Promise.resolve(),
    deleteSubfolder: () => Promise.resolve(),
  }),
}));

describe('DownloadSettingsDialog', () => {
  const mockOnClose = jest.fn();
  const mockOnConfirm = jest.fn();

  const defaultProps = {
    open: true,
    onClose: mockOnClose,
    onConfirm: mockOnConfirm,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  describe('Rendering', () => {
    test('renders dialog when open is true', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      expect(screen.getByText('Download Settings')).toBeInTheDocument();
      expect(screen.getByTestId('SettingsIcon')).toBeInTheDocument();
    });

    test('does not render dialog when open is false', () => {
      render(<DownloadSettingsDialog {...defaultProps} open={false} />);

      expect(screen.queryByText('Download Settings')).not.toBeInTheDocument();
    });

    test('renders manual mode alert for single video', () => {
      render(<DownloadSettingsDialog {...defaultProps} videoCount={1} mode="manual" />);

      expect(screen.getByText('You are about to download 1 video.')).toBeInTheDocument();
    });

    test('renders manual mode alert for multiple videos', () => {
      render(<DownloadSettingsDialog {...defaultProps} videoCount={5} mode="manual" />);

      expect(screen.getByText('You are about to download 5 videos.')).toBeInTheDocument();
    });

    test('renders channel mode alert', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      expect(screen.getByText('Downloading new videos from auto-download enabled channels/tabs and playlists. Channel and playlist settings and filters will be applied per channel/playlist.')).toBeInTheDocument();
    });

    test('renders custom settings toggle', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      expect(screen.getByLabelText('Use custom settings for this download')).toBeInTheDocument();
    });

    test('renders re-download toggle without enabling custom settings', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      expect(screen.getByRole('checkbox', { name: /Use custom settings/i })).not.toBeChecked();
      expect(screen.getByLabelText('Allow re-downloading previously fetched videos')).toBeInTheDocument();
    });

    test('shows summary box with quality info', () => {
      render(
        <DownloadSettingsDialog
          {...defaultProps}
          defaultResolution="720"
        />
      );

      // Should show the summary box with quality
      const summaryBox = screen.getByTestId('settings-summary');
      expect(summaryBox).toBeInTheDocument();
      expect(within(summaryBox).getByText(/Quality:/)).toBeInTheDocument();
      expect(within(summaryBox).getByText('720p (HD)')).toBeInTheDocument();
    });

    test('shows summary box with destination info', () => {
      render(
        <DownloadSettingsDialog
          {...defaultProps}
          defaultResolution="1080"
        />
      );

      // Should show destination behavior
      expect(screen.getByText(/Destination:/)).toBeInTheDocument();
      expect(screen.getByText('Per channel settings (or global default)')).toBeInTheDocument();
    });

    test('renders warning for missing videos when missingVideoCount is 1 in manual mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} missingVideoCount={1} mode="manual" />);

      expect(screen.getByText('1 video was previously downloaded.')).toBeInTheDocument();
    });

    test('renders warning for missing videos when missingVideoCount is greater than 1 in manual mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} missingVideoCount={5} mode="manual" />);

      expect(screen.getByText('5 videos were previously downloaded.')).toBeInTheDocument();
    });

    test('renders warning for missing videos when missingVideoCount is 1 in channel mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} missingVideoCount={1} mode="channel" />);

      expect(screen.getByText('Re-downloading 1 previously downloaded video.')).toBeInTheDocument();
    });

    test('renders warning for missing videos when missingVideoCount is greater than 1 in channel mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} missingVideoCount={5} mode="channel" />);

      expect(screen.getByText('Re-downloading 5 previously downloaded videos.')).toBeInTheDocument();
    });

    test('does not render missing videos warning when missingVideoCount is 0', () => {
      render(<DownloadSettingsDialog {...defaultProps} missingVideoCount={0} />);

      expect(screen.queryByText(/Re-downloading.*previously downloaded/)).not.toBeInTheDocument();
    });

    test('renders resolution dropdown with all options', async () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      // First enable custom settings
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      fireEvent.mouseDown(resolutionSelect);

      // Wait for dropdown to be visible
      await waitFor(() => {
        expect(screen.getByRole('option', { name: '360p' })).toBeInTheDocument();
      });

      // Then check all options are present
      expect(screen.getByRole('option', { name: '360p' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: '480p' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: '720p (HD)' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: '1080p (Full HD)' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: '1440p (2K)' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: '2160p (4K)' })).toBeInTheDocument();
    });

    test('renders video count field in channel mode when custom settings enabled', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      // Enable custom settings to see video count field
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      expect(screen.getByLabelText('Number of videos to download per channel')).toBeInTheDocument();
    });

    test('does not render video count field in manual mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      // Enable custom settings
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      expect(screen.queryByLabelText('Number of videos to download per channel')).not.toBeInTheDocument();
    });

    test('renders action buttons', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Start Download/i })).toBeInTheDocument();
      expect(screen.getByTestId('DownloadIcon')).toBeInTheDocument();
    });

    test('explains YouTube quality under the resolution field', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      fireEvent.click(screen.getByRole('checkbox', { name: /Use custom settings/i }));

      expect(screen.getByText(/YouTube will provide the best available quality/i)).toBeInTheDocument();
    });

    test('renders audio format options above the dialog when custom settings are enabled', async () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      fireEvent.click(screen.getByRole('checkbox', { name: /Use custom settings/i }));

      fireEvent.mouseDown(screen.getByLabelText('Download Type'));

      await waitFor(() => {
        expect(screen.getByRole('option', { name: 'Video + MP3' })).toBeInTheDocument();
      });

      expect(screen.getByRole('option', { name: 'MP3 Only' })).toBeInTheDocument();
      const content = screen.getByTestId('select-content');
      expect(content).toHaveStyle({ zIndex: '1470' });
    });

    test('renders rating options above the dialog when custom settings are enabled', async () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      fireEvent.click(screen.getByRole('checkbox', { name: /Use custom settings/i }));

      fireEvent.mouseDown(screen.getByLabelText('Content Rating'));

      await waitFor(() => {
        expect(screen.getByRole('option', { name: /PG-13/ })).toBeInTheDocument();
      });

      expect(screen.getByRole('option', { name: /TV-MA/ })).toBeInTheDocument();
      const content = screen.getByTestId('select-content');
      expect(content).toHaveStyle({ zIndex: '1470' });
    });
  });

  describe('Default Values', () => {
    test('resolution defaults to No override', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      // Enable custom settings to see resolution select
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      expect(resolutionSelect).toHaveTextContent('No override (use channel/playlist settings)');
    });

    test('resolution stays at No override regardless of defaultResolution', () => {
      render(<DownloadSettingsDialog {...defaultProps} defaultResolution="720" />);

      // Enable custom settings to see resolution select
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      expect(resolutionSelect).toHaveTextContent('No override (use channel/playlist settings)');
    });

    test('uses default video count of 3 in channel mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      // Enable custom settings to see video count select
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const videoCountSelect = screen.getByLabelText('Number of videos to download per channel');
      expect(videoCountSelect).toHaveTextContent('3 videos');
    });

    test('uses custom default video count when provided', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" defaultVideoCount={10} />);

      // Enable custom settings to see video count select
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const videoCountSelect = screen.getByLabelText('Number of videos to download per channel');
      expect(videoCountSelect).toHaveTextContent('10 videos');
    });

    test('shows summary box with quality when custom settings disabled', () => {
      render(<DownloadSettingsDialog {...defaultProps} defaultResolution="720" />);

      // Summary box should show quality
      const summaryBox = screen.getByTestId('settings-summary');
      expect(summaryBox).toBeInTheDocument();
      expect(within(summaryBox).getByText('720p (HD)')).toBeInTheDocument();
    });

    test('shows summary box with video count in channel mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" defaultVideoCount={5} defaultResolution="1080" />);

      // Summary box should show videos per channel in channel mode
      expect(screen.getByTestId('settings-summary')).toBeInTheDocument();
      expect(screen.getByText(/Videos per channel:/)).toBeInTheDocument();
      expect(screen.getByText('5')).toBeInTheDocument();
    });

    test('shows per channel/playlist quality with global fallback in channel mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" defaultResolution="720" />);

      const summaryBox = screen.getByTestId('settings-summary');
      // Channel mode resolves quality per channel/playlist; the global is only a fallback,
      // so it must not be presented as the single quality value.
      expect(within(summaryBox).getByText('Per channel/playlist (global 720p)')).toBeInTheDocument();
      expect(within(summaryBox).queryByText('720p (HD)')).not.toBeInTheDocument();
    });
  });

  describe('Custom Settings Toggle', () => {
    test('collapses resolution select when custom settings off', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      // Custom settings section should be in collapsed state when custom settings is off
      // The Collapse component keeps children mounted but hidden
      const customSettingsToggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      expect(customSettingsToggle).not.toBeChecked();
    });

    test('shows resolution select when custom settings on', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      expect(resolutionSelect).toBeInTheDocument();
      expect(resolutionSelect).toBeVisible();
    });

    test('shows summary box when custom settings off', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      // Summary box should be visible when custom settings is off
      const summaryBox = screen.getByTestId('settings-summary');
      expect(summaryBox).toBeVisible();
    });

    test('collapses summary box when custom settings on', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      // Summary should be visible initially
      const summaryBox = screen.getByTestId('settings-summary');
      expect(summaryBox).toBeVisible();

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      // After toggle, custom settings section should be visible
      expect(screen.getByTestId('custom-settings-section')).toBeVisible();
    });

    test('shows custom settings section when toggle is on', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      // Custom settings section should be visible
      expect(screen.getByTestId('custom-settings-section')).toBeVisible();
    });
  });

  describe('Resolution Selection', () => {
    test('changes resolution when selection is made', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      fireEvent.mouseDown(resolutionSelect);

      const option720p = screen.getByText('720p (HD)');
      fireEvent.click(option720p);

      expect(resolutionSelect).toHaveTextContent('720p (HD)');
    });

    test('shows 4K warning when 2160p is selected', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      fireEvent.mouseDown(resolutionSelect);

      const option4K = screen.getByText('2160p (4K)');
      fireEvent.click(option4K);

      expect(screen.getByText(/4K videos may take significantly longer to download/i)).toBeInTheDocument();
    });

    test('does not show 4K warning for other resolutions', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      // Resolution defaults to No override, so no warning should show
      expect(screen.queryByText(/4K videos may take significantly longer/i)).not.toBeInTheDocument();
    });
  });

  describe('Video Count Dropdown', () => {
    test('allows selecting different video counts', async () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const videoCountSelect = screen.getByLabelText('Number of videos to download per channel');
      fireEvent.mouseDown(videoCountSelect);

      await waitFor(() => {
        expect(screen.getByRole('option', { name: '5 videos' })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('option', { name: '5 videos' }));
      expect(videoCountSelect).toHaveTextContent('5 videos');
    });

    test('shows all available options from 1 to 10', async () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const videoCountSelect = screen.getByLabelText('Number of videos to download per channel');
      fireEvent.mouseDown(videoCountSelect);

      await waitFor(() => {
        expect(screen.getByRole('option', { name: '1 video' })).toBeInTheDocument();
      });

      // Check all options are present
      expect(screen.getByRole('option', { name: '1 video' })).toBeInTheDocument();
      for (let i = 2; i <= 10; i++) {
        expect(screen.getByRole('option', { name: `${i} videos` })).toBeInTheDocument();
      }
    });

    test('includes current value if greater than 10', async () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" defaultVideoCount={15} />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const videoCountSelect = screen.getByLabelText('Number of videos to download per channel');
      expect(videoCountSelect).toHaveTextContent('15 videos');

      fireEvent.mouseDown(videoCountSelect);

      await waitFor(() => {
        expect(screen.getByRole('option', { name: '15 videos' })).toBeInTheDocument();
      });

      // Should have 1-10 plus the current value of 15
      expect(screen.getByRole('option', { name: '15 videos' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: '10 videos' })).toBeInTheDocument();
    });

    test('shows dropdown when custom settings are on', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      // Custom settings is off initially
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      expect(toggle).not.toBeChecked();

      // Enable custom settings
      fireEvent.click(toggle);

      // Should be visible when custom settings is on
      const videoCountSelect = screen.getByLabelText('Number of videos to download per channel');
      expect(videoCountSelect).toBeVisible();
    });
  });

  describe('LocalStorage Integration', () => {
    test('saves settings to localStorage on confirm for manual mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      fireEvent.mouseDown(resolutionSelect);
      fireEvent.click(screen.getByText('720p (HD)'));

      const confirmButton = screen.getByRole('button', { name: /Start Download/i });
      fireEvent.click(confirmButton);

      const saved = JSON.parse(localStorage.getItem('youtarr_download_settings') || '{}');
      expect(saved).toEqual({
        useCustom: true,
        resolution: '720',
        allowRedownload: false,
        rating: null,
      });
    });

    test('saves settings to localStorage on confirm for channel mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const videoCountSelect = screen.getByLabelText('Number of videos to download per channel');
      fireEvent.mouseDown(videoCountSelect);
      fireEvent.click(screen.getByRole('option', { name: '10 videos' }));

      const confirmButton = screen.getByRole('button', { name: /Start Download/i });
      fireEvent.click(confirmButton);

      const saved = JSON.parse(localStorage.getItem('youtarr_channel_settings') || '{}');
      expect(saved).toEqual({
        useCustom: true,
        resolution: null,
        videoCount: 10,
        allowRedownload: false,
        rating: null,
      });
    });
  });

  describe('hideRedownloadOption', () => {
    test('hides the re-download toggle when hideRedownloadOption is set', () => {
      render(<DownloadSettingsDialog {...defaultProps} hideRedownloadOption />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      expect(
        screen.queryByLabelText('Allow re-downloading previously fetched videos')
      ).not.toBeInTheDocument();
    });

    test('never emits allowRedownload when hidden, even with missing videos', () => {
      // missingVideoCount > 0 normally auto-enables the re-download toggle;
      // with the option hidden that path must stay off too.
      render(
        <DownloadSettingsDialog
          {...defaultProps}
          hideRedownloadOption
          missingVideoCount={3}
          mode="manual"
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith(null);
    });
  });

  describe('Protect from auto-removal', () => {
    const protectToggle = () =>
      screen.getByRole('checkbox', { name: 'Protect this download from auto-removal' });
    const startDownload = () => fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

    test('offers the protect toggle, turned off, for a manual download', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      expect(protectToggle()).not.toBeChecked();
    });

    test('does not offer the protect toggle for a channel download run', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      expect(
        screen.queryByRole('checkbox', { name: 'Protect this download from auto-removal' })
      ).not.toBeInTheDocument();
    });

    test('emits protect when the user turns the toggle on', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      fireEvent.click(protectToggle());
      startDownload();

      expect(mockOnConfirm).toHaveBeenCalledWith({ protect: true });
    });

    test('starts with the toggle on when protection is the default', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" defaultProtect />);

      expect(protectToggle()).toBeChecked();
    });

    test('emits protect for an untouched dialog when protection is the default', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" defaultProtect />);

      startDownload();

      expect(mockOnConfirm).toHaveBeenCalledWith({ protect: true });
    });

    test('emits no protect when the user turns a default-on toggle off', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" defaultProtect />);

      fireEvent.click(protectToggle());
      startDownload();

      expect(mockOnConfirm).toHaveBeenCalledWith(null);
    });

    test('returns to the default when the dialog is reopened', () => {
      const { rerender } = render(<DownloadSettingsDialog {...defaultProps} mode="manual" defaultProtect />);
      fireEvent.click(protectToggle());

      rerender(<DownloadSettingsDialog {...defaultProps} open={false} mode="manual" defaultProtect />);
      rerender(<DownloadSettingsDialog {...defaultProps} open={true} mode="manual" defaultProtect />);

      expect(protectToggle()).toBeChecked();
    });

    test('never emits protect for a channel download run, even when protection is the default', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" defaultProtect />);

      startDownload();

      expect(mockOnConfirm).toHaveBeenCalledWith(null);
    });
  });

  describe('Confirm Action', () => {
    test('calls onConfirm with settings when custom settings enabled', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      fireEvent.mouseDown(resolutionSelect);
      fireEvent.click(screen.getByText('720p (HD)'));

      const confirmButton = screen.getByRole('button', { name: /Start Download/i });
      fireEvent.click(confirmButton);

      expect(mockOnConfirm).toHaveBeenCalledWith({ resolution: '720' });
    });

    test('calls onConfirm with null when custom settings disabled', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      const confirmButton = screen.getByRole('button', { name: /Start Download/i });
      fireEvent.click(confirmButton);

      expect(mockOnConfirm).toHaveBeenCalledWith(null);
    });

    test('includes video count in channel mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const videoCountSelect = screen.getByLabelText('Number of videos to download per channel');
      fireEvent.mouseDown(videoCountSelect);
      fireEvent.click(screen.getByRole('option', { name: '7 videos' }));

      const confirmButton = screen.getByRole('button', { name: /Start Download/i });
      fireEvent.click(confirmButton);

      expect(mockOnConfirm).toHaveBeenCalledWith({ videoCount: 7 });
    });

    test('omits video count in channel mode when left at the default', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" defaultVideoCount={5} />);

      fireEvent.click(screen.getByRole('checkbox', { name: /Use custom settings/i }));
      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith(null);
    });

    test('emits nothing when custom settings enabled but untouched', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" defaultResolution="1080" />);

      fireEvent.click(screen.getByRole('checkbox', { name: /Use custom settings/i }));
      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith(null);
    });

    test('omits resolution after switching back to No override', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      fireEvent.click(screen.getByRole('checkbox', { name: /Use custom settings/i }));

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      fireEvent.mouseDown(resolutionSelect);
      fireEvent.click(screen.getByText('720p (HD)'));

      fireEvent.mouseDown(resolutionSelect);
      fireEvent.click(screen.getByRole('option', { name: /No override/i }));

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith(null);
    });
  });

  describe('Cancel Action', () => {
    test('calls onClose when cancel button clicked', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      const cancelButton = screen.getByRole('button', { name: 'Cancel' });
      fireEvent.click(cancelButton);

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    test('calls onClose when dialog backdrop clicked', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      // Find the backdrop by test id
      const backdrop = screen.getByTestId('dialog-backdrop');
      fireEvent.click(backdrop);

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    test('calls onClose when canceled after interaction', () => {
      const { rerender } = render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      // Make a change
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);
      expect(toggle).toBeChecked();

      // Cancel
      const cancelButton = screen.getByRole('button', { name: 'Cancel' });
      fireEvent.click(cancelButton);

      // Should have called onClose
      expect(mockOnClose).toHaveBeenCalledTimes(1);

      // When dialog is closed and reopened, it starts fresh
      rerender(<DownloadSettingsDialog {...defaultProps} open={false} mode="manual" />);

      // Cleanup and render fresh instance
      const { unmount } = render(<DownloadSettingsDialog {...defaultProps} open={false} mode="manual" />);
      unmount();

      render(<DownloadSettingsDialog {...defaultProps} open={true} mode="manual" />);
      // New instance should start with defaults
      const newToggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      expect(newToggle).not.toBeChecked();
    });
  });

  describe('Re-download Functionality', () => {
    test('checks re-download toggle and leaves custom settings off when missing videos are present', () => {
      render(<DownloadSettingsDialog {...defaultProps} missingVideoCount={3} />);

      const redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      expect(redownloadToggle).toBeChecked();
      expect(screen.getByRole('checkbox', { name: /Use custom settings/i })).not.toBeChecked();
    });

    test('emits only allowRedownload when auto-enabled and otherwise untouched', () => {
      render(<DownloadSettingsDialog {...defaultProps} missingVideoCount={3} mode="manual" />);

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith({ allowRedownload: true });
    });

    test('emits resolution alongside the auto-enabled allowRedownload when user selects one', () => {
      render(<DownloadSettingsDialog {...defaultProps} missingVideoCount={3} mode="manual" />);

      fireEvent.click(screen.getByRole('checkbox', { name: /Use custom settings/i }));

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      fireEvent.mouseDown(resolutionSelect);
      fireEvent.click(screen.getByText('720p (HD)'));

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith({ resolution: '720', allowRedownload: true });
    });

    test('does not auto-open custom settings when no missing videos', () => {
      render(<DownloadSettingsDialog {...defaultProps} missingVideoCount={0} />);

      const customToggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      expect(customToggle).not.toBeChecked();
    });

    test('does not auto-check re-download toggle when no missing videos', () => {
      render(<DownloadSettingsDialog {...defaultProps} missingVideoCount={0} />);

      // Enable custom settings to see re-download toggle
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      expect(redownloadToggle).not.toBeChecked();
    });

    test('calls onConfirm with allowRedownload true when toggle is checked', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      // Enable custom settings
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      fireEvent.click(redownloadToggle);

      const confirmButton = screen.getByRole('button', { name: /Start Download/i });
      fireEvent.click(confirmButton);

      expect(mockOnConfirm).toHaveBeenCalledWith({ allowRedownload: true });
    });

    test('does not emit a resolution override the user never selected', () => {
      render(<DownloadSettingsDialog {...defaultProps} defaultResolution="720" />);

      // Enable custom settings
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      // Enable re-download
      const redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      fireEvent.click(redownloadToggle);

      const confirmButton = screen.getByRole('button', { name: /Start Download/i });
      fireEvent.click(confirmButton);

      expect(mockOnConfirm).toHaveBeenCalledWith({ allowRedownload: true });
    });

    test('saves allowRedownload state to localStorage', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      // Enable custom settings
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      fireEvent.click(redownloadToggle);

      const confirmButton = screen.getByRole('button', { name: /Start Download/i });
      fireEvent.click(confirmButton);

      const saved = JSON.parse(localStorage.getItem('youtarr_download_settings') || '{}');
      expect(saved.allowRedownload).toBe(true);
    });

    test('marks user as having interacted when changing re-download toggle', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      // Enable custom settings
      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      fireEvent.click(redownloadToggle);

      // Save something to localStorage
      localStorage.setItem('youtarr_download_settings', JSON.stringify({
        useCustom: true,
        resolution: '360',
        allowRedownload: false,
      }));

      // Component should not reload from localStorage after interaction
      expect(redownloadToggle).toBeChecked();
    });
  });

  describe('State Management', () => {
    test('resets state when dialog is closed and reopened', () => {
      const { rerender } = render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      // Make changes
      const customToggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(customToggle);
      expect(customToggle).toBeChecked();

      const redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      fireEvent.click(redownloadToggle);
      expect(redownloadToggle).toBeChecked();

      // Close dialog
      rerender(<DownloadSettingsDialog {...defaultProps} open={false} mode="manual" />);

      // Reopen dialog
      rerender(<DownloadSettingsDialog {...defaultProps} open={true} mode="manual" />);

      // State should be reset
      const newCustomToggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      expect(newCustomToggle).not.toBeChecked();

      // Re-enable custom settings to check re-download toggle
      fireEvent.click(newCustomToggle);
      const newRedownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      expect(newRedownloadToggle).not.toBeChecked();
    });

    test('preserves quality in summary when dialog reopens', () => {
      const { rerender } = render(
        <DownloadSettingsDialog
          {...defaultProps}
          defaultResolution="720"
        />
      );

      // Summary should show the quality
      let summaryBox = screen.getByTestId('settings-summary');
      expect(summaryBox).toBeInTheDocument();
      expect(within(summaryBox).getByText('720p (HD)')).toBeInTheDocument();

      // Close and reopen
      rerender(
        <DownloadSettingsDialog
          {...defaultProps}
          open={false}
          defaultResolution="720"
        />
      );

      rerender(
        <DownloadSettingsDialog
          {...defaultProps}
          open={true}
          defaultResolution="720"
        />
      );

      // Should still show quality in summary
      summaryBox = screen.getByTestId('settings-summary');
      expect(summaryBox).toBeInTheDocument();
      expect(within(summaryBox).getByText('720p (HD)')).toBeInTheDocument();
    });

    test('auto-enables redownload toggle again when reopened with missing videos', () => {
      const { rerender } = render(
        <DownloadSettingsDialog {...defaultProps} missingVideoCount={3} />
      );

      // Re-download auto-checked
      let redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      expect(redownloadToggle).toBeChecked();

      // User unchecks it
      fireEvent.click(redownloadToggle);
      expect(redownloadToggle).not.toBeChecked();

      // Close dialog
      rerender(<DownloadSettingsDialog {...defaultProps} open={false} missingVideoCount={3} />);

      // Reopen with missing videos again
      rerender(<DownloadSettingsDialog {...defaultProps} open={true} missingVideoCount={3} />);

      // Auto-checked again (hasUserInteracted was reset)
      redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      expect(redownloadToggle).toBeChecked();
    });
  });

  describe('File Structure Override Select', () => {
    const openCustomSettings = () => {
      const customToggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(customToggle);
    };

    test('renders the file structure select when custom settings enabled in manual mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      expect(screen.getByLabelText('Video File Structure')).toBeInTheDocument();
    });

    test('defaults to Use channel/global settings', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      expect(screen.getByLabelText('Video File Structure')).toHaveTextContent(
        'Use channel/global settings'
      );
    });

    test('does not render the file structure select in channel mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);
      const customToggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(customToggle);

      expect(screen.queryByLabelText('Video File Structure')).not.toBeInTheDocument();
    });

    test('calls onConfirm with skipVideoFolder true when Force flat is selected', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Video File Structure'));
      await user.click(screen.getByRole('option', { name: /Force flat/i }));

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ skipVideoFolder: true })
      );
    });

    test('calls onConfirm with skipVideoFolder false when Force individual video subfolders is selected', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Video File Structure'));
      await user.click(screen.getByRole('option', { name: /Force individual video subfolders/i }));

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ skipVideoFolder: false })
      );
    });

    test('omits skipVideoFolder when returned to Use channel/global settings', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Video File Structure'));
      await user.click(screen.getByRole('option', { name: /Force flat/i }));
      await user.click(screen.getByLabelText('Video File Structure'));
      await user.click(screen.getByRole('option', { name: /Use channel\/global settings/i }));

      const redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      fireEvent.click(redownloadToggle);

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      const payload = mockOnConfirm.mock.calls[0][0];
      expect(payload).toEqual({ allowRedownload: true });
      expect(payload).not.toHaveProperty('skipVideoFolder');
    });

    test('omits skipVideoFolder when custom settings are disabled', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Video File Structure'));
      await user.click(screen.getByRole('option', { name: /Force flat/i }));

      const redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      fireEvent.click(redownloadToggle);

      // Disable custom settings again
      const customToggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(customToggle);

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      const payload = mockOnConfirm.mock.calls[0][0];
      expect(payload).toEqual({ allowRedownload: true });
      expect(payload).not.toHaveProperty('skipVideoFolder');
    });

    test('resets file structure when dialog is closed and reopened', async () => {
      const user = userEvent.setup();
      const { rerender } = render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Video File Structure'));
      await user.click(screen.getByRole('option', { name: /Force flat/i }));
      expect(screen.getByLabelText('Video File Structure')).toHaveTextContent('Force flat');

      rerender(<DownloadSettingsDialog {...defaultProps} open={false} mode="manual" />);
      rerender(<DownloadSettingsDialog {...defaultProps} open={true} mode="manual" />);

      openCustomSettings();
      expect(screen.getByLabelText('Video File Structure')).toHaveTextContent(
        'Use channel/global settings'
      );
    });
  });

  describe('Download Type Override Select', () => {
    const openCustomSettings = () => {
      fireEvent.click(screen.getByRole('checkbox', { name: /Use custom settings/i }));
    };

    test('defaults to No override naming the per-channel fallback', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      expect(screen.getByLabelText('Download Type')).toHaveTextContent(
        'No override (per channel, else Video Only)'
      );
    });

    test('shows the channel setting in the No override option when known', () => {
      render(
        <DownloadSettingsDialog
          {...defaultProps}
          mode="manual"
          defaultAudioFormat="mp3_only"
          defaultAudioFormatSource="channel"
        />
      );
      openCustomSettings();

      expect(screen.getByLabelText('Download Type')).toHaveTextContent(
        'No override (channel setting: MP3 Only)'
      );
    });

    test('shows the playlist setting behind the per-channel fallback in the No override option', () => {
      render(
        <DownloadSettingsDialog
          {...defaultProps}
          mode="manual"
          defaultAudioFormat="mp3_only"
          defaultAudioFormatSource="playlist"
        />
      );
      openCustomSettings();

      expect(screen.getByLabelText('Download Type')).toHaveTextContent(
        'No override (per channel, else playlist setting: MP3 Only)'
      );
    });

    test('explains the per-channel fallback in helper text when no override is selected', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      expect(
        screen.getByText(/Configured channels use their Download Type setting/)
      ).toBeInTheDocument();
    });

    test('omits the fallback helper text when the channel setting is already shown', () => {
      render(
        <DownloadSettingsDialog
          {...defaultProps}
          mode="manual"
          defaultAudioFormat="mp3_only"
          defaultAudioFormatSource="channel"
        />
      );
      openCustomSettings();

      expect(
        screen.queryByText(/Configured channels use their Download Type setting/)
      ).not.toBeInTheDocument();
    });

    test('hides the fallback helper text once an override is chosen', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Download Type'));
      await user.click(screen.getByRole('option', { name: 'Video Only' }));

      expect(
        screen.queryByText(/Configured channels use their Download Type setting/)
      ).not.toBeInTheDocument();
    });

    test('emits an explicit null audioFormat when Video Only is selected', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Download Type'));
      await user.click(screen.getByRole('option', { name: 'Video Only' }));

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ audioFormat: null })
      );
    });

    test('emits mp3_only when MP3 Only is selected', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Download Type'));
      await user.click(screen.getByRole('option', { name: 'MP3 Only' }));

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ audioFormat: 'mp3_only' })
      );
    });

    test('omits audioFormat after switching back to No override', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Download Type'));
      await user.click(screen.getByRole('option', { name: 'Video Only' }));
      await user.click(screen.getByLabelText('Download Type'));
      await user.click(
        screen.getByRole('option', { name: /No override \(per channel, else Video Only\)/i })
      );

      fireEvent.click(screen.getByRole('checkbox', { name: /Allow re-downloading/i }));
      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      const payload = mockOnConfirm.mock.calls[0][0];
      expect(payload).toEqual({ allowRedownload: true });
      expect(payload).not.toHaveProperty('audioFormat');
    });

    test('does not show the MP3 helper text when Video Only is selected', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Download Type'));
      await user.click(screen.getByRole('option', { name: 'Video Only' }));

      expect(screen.queryByText(/192kbps/)).not.toBeInTheDocument();
    });

    test('shows the MP3 helper text when an MP3 format is selected', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      await user.click(screen.getByLabelText('Download Type'));
      await user.click(screen.getByRole('option', { name: 'MP3 Only' }));

      expect(screen.getByText(/192kbps/)).toBeInTheDocument();
    });
  });

  describe('Large Batch Warning', () => {
    const renderDialog = (props: { videoCount?: number }) =>
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" {...props} />);

    test('warns when the batch exceeds the large-download threshold', () => {
      renderDialog({ videoCount: 51 });
      expect(screen.getByText(/large batch/i)).toBeInTheDocument();
    });

    test('does not warn for a small batch', () => {
      renderDialog({ videoCount: 10 });
      expect(screen.queryByText(/large batch/i)).not.toBeInTheDocument();
    });
  });

  describe('Edge Cases', () => {
    test('handles undefined videoCount in manual mode', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);

      // Should show generic message when videoCount is undefined
      expect(screen.getByText('You are about to download undefined videos.')).toBeInTheDocument();
    });

    test('handles missing resolution in RESOLUTION_OPTIONS', () => {
      render(<DownloadSettingsDialog {...defaultProps} defaultResolution="9999" />);

      // Summary box should show the raw resolution value
      expect(screen.getByTestId('settings-summary')).toBeInTheDocument();
      expect(screen.getByText('9999p')).toBeInTheDocument();
    });

    test('handles localStorage being unavailable', () => {
      const originalSetItem = Storage.prototype.setItem;
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();

      // Mock localStorage setItem to throw error
      Storage.prototype.setItem = jest.fn(() => {
        throw new Error('localStorage not available');
      });

      render(<DownloadSettingsDialog {...defaultProps} />);

      // Try to save settings - should handle error gracefully
      const confirmButton = screen.getByRole('button', { name: /Start Download/i });

      expect(() => {
        fireEvent.click(confirmButton);
      }).not.toThrow();

      // Verify error was logged when trying to save
      expect(consoleSpy).toHaveBeenCalledWith('Failed to save settings to localStorage:', expect.any(Error));

      // Restore localStorage methods
      Storage.prototype.setItem = originalSetItem;
      consoleSpy.mockRestore();
    });

    test('marks user as having interacted when toggling custom settings', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      // Save something to localStorage
      localStorage.setItem('youtarr_download_settings', JSON.stringify({
        useCustom: false,
        resolution: '360',
      }));

      // Component should not reload from localStorage after interaction
      expect(toggle).toBeChecked();
    });

    test('marks user as having interacted when changing resolution', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const resolutionSelect = screen.getByLabelText('Maximum Resolution');
      fireEvent.mouseDown(resolutionSelect);
      fireEvent.click(screen.getByText('720p (HD)'));

      // Save something to localStorage
      localStorage.setItem('youtarr_download_settings', JSON.stringify({
        useCustom: true,
        resolution: '360',
      }));

      // Component should not reload from localStorage after interaction
      expect(resolutionSelect).toHaveTextContent('720p (HD)');
    });

    test('marks user as having interacted when changing video count', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="channel" />);

      const toggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      fireEvent.click(toggle);

      const videoCountSelect = screen.getByLabelText('Number of videos to download per channel');
      fireEvent.mouseDown(videoCountSelect);
      fireEvent.click(screen.getByRole('option', { name: '8 videos' }));

      // Save something to localStorage
      localStorage.setItem('youtarr_channel_settings', JSON.stringify({
        useCustom: true,
        resolution: '1080',
        videoCount: 5,
      }));

      // Component should not reload from localStorage after interaction
      expect(videoCountSelect).toHaveTextContent('8 videos');
    });
  });

  describe('Replace and unavailable counts', () => {
    test('shows singular replace warning when replaceVideoCount is 1', () => {
      render(<DownloadSettingsDialog {...defaultProps} replaceVideoCount={1} />);

      expect(
        screen.getByText('1 video already exists on disk and will be re-downloaded and replaced.')
      ).toBeInTheDocument();
    });

    test('shows plural replace warning when replaceVideoCount is greater than 1', () => {
      render(<DownloadSettingsDialog {...defaultProps} replaceVideoCount={4} />);

      expect(
        screen.getByText('4 videos already exist on disk and will be re-downloaded and replaced.')
      ).toBeInTheDocument();
    });

    test('enables re-download and leaves custom settings off when replaceVideoCount > 0', () => {
      render(<DownloadSettingsDialog {...defaultProps} replaceVideoCount={2} />);

      const customToggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      expect(customToggle).not.toBeChecked();

      const redownloadToggle = screen.getByRole('checkbox', { name: /Allow re-downloading/i });
      expect(redownloadToggle).toBeChecked();
    });

    test('emits allowRedownload when auto-enabled via replaceVideoCount and confirmed untouched', () => {
      render(<DownloadSettingsDialog {...defaultProps} replaceVideoCount={2} mode="manual" />);

      fireEvent.click(screen.getByRole('button', { name: /Start Download/i }));

      expect(mockOnConfirm).toHaveBeenCalledWith({ allowRedownload: true });
    });

    test('shows singular skip note when unavailableVideoCount is 1', () => {
      render(<DownloadSettingsDialog {...defaultProps} unavailableVideoCount={1} />);

      expect(
        screen.getByText('1 selected video is no longer available on YouTube and will be skipped.')
      ).toBeInTheDocument();
    });

    test('shows plural skip note when unavailableVideoCount is greater than 1', () => {
      render(<DownloadSettingsDialog {...defaultProps} unavailableVideoCount={3} />);

      expect(
        screen.getByText('3 selected videos are no longer available on YouTube and will be skipped.')
      ).toBeInTheDocument();
    });

    test('unavailableVideoCount alone does not auto-enable re-download', () => {
      render(<DownloadSettingsDialog {...defaultProps} unavailableVideoCount={2} />);

      const customToggle = screen.getByRole('checkbox', { name: /Use custom settings/i });
      expect(customToggle).not.toBeChecked();
    });

    test('renders neither new alert when the new props are omitted', () => {
      render(<DownloadSettingsDialog {...defaultProps} />);

      expect(screen.queryByText(/already exists? on disk/)).not.toBeInTheDocument();
      expect(screen.queryByText(/no longer available on YouTube/)).not.toBeInTheDocument();
    });
  });

  describe('TV show channel', () => {
    const EPISODE_LINE = 'Saves as an episode of My Show.';
    const REGULAR_LINE = 'Saves as a regular video in __Kids, not as an episode. It will not appear in My Show '
      + 'on your media server until this channel\'s videos are next moved.';
    const EPISODE_LINE_WITH_SHOWS = 'Saves as an episode of My Show or one of its shows.';
    const REGULAR_LINE_WITH_SHOWS = 'Saves as a regular video in __Kids, not as an episode. It will not appear in My Show '
      + 'or its shows on your media server until this channel\'s videos are next moved.';

    beforeEach(() => {
      mockSubfolders = ['__Kids'];
    });

    afterEach(() => {
      mockSubfolders = [];
    });

    const openCustomSettings = () => {
      fireEvent.click(screen.getByRole('checkbox', { name: /Use custom settings/i }));
    };

    const openDownloadTypeOptions = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByLabelText('Download Type'));
      const listbox = await screen.findByRole('listbox');
      return {
        videoAndMp3: within(listbox).getByRole('option', { name: 'Video + MP3' }),
        mp3Only: within(listbox).getByRole('option', { name: 'MP3 Only' }),
      };
    };

    test('says the download is saved as an episode and disables the MP3 types', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" tvShowName="My Show" />);

      expect(screen.getByText(EPISODE_LINE)).toBeInTheDocument();
      openCustomSettings();
      expect(screen.getByText('TV shows are video-only.')).toBeInTheDocument();
      const { videoAndMp3, mp3Only } = await openDownloadTypeOptions(user);
      expect(videoAndMp3).toHaveAttribute('aria-disabled', 'true');
      expect(mp3Only).toHaveAttribute('aria-disabled', 'true');
    });

    test('says a chosen folder saves a regular video and enables the MP3 types', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" tvShowName="My Show" />);
      openCustomSettings();

      await user.click(screen.getByRole('combobox', { name: 'Override Destination' }));
      await user.click(within(screen.getByRole('listbox')).getByText('__Kids'));

      expect(screen.getByText(REGULAR_LINE)).toBeInTheDocument();
      expect(screen.queryByText(EPISODE_LINE)).not.toBeInTheDocument();
      expect(screen.queryByText('TV shows are video-only.')).not.toBeInTheDocument();
      const { videoAndMp3, mp3Only } = await openDownloadTypeOptions(user);
      expect(videoAndMp3).not.toHaveAttribute('aria-disabled', 'true');
      expect(mp3Only).not.toHaveAttribute('aria-disabled', 'true');
    });

    test('warns that a video saved in a chosen folder is not an episode', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" tvShowName="My Show" />);
      openCustomSettings();

      await user.click(screen.getByRole('combobox', { name: 'Override Destination' }));
      await user.click(within(screen.getByRole('listbox')).getByText('__Kids'));

      expect(screen.getAllByRole('alert').find((alert) => alert.textContent === REGULAR_LINE)).toBeDefined();
    });

    test('keeps the episode line a plain line, not a warning', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" tvShowName="My Show" />);

      expect(screen.queryAllByRole('alert').filter((alert) => alert.textContent?.includes(EPISODE_LINE))).toHaveLength(0);
    });

    test('says the download can be an episode of one of the channel\'s shows when it has shows', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" tvShowName="My Show" tvHasShows />);

      expect(screen.getByText(EPISODE_LINE_WITH_SHOWS)).toBeInTheDocument();
      expect(screen.queryByText(EPISODE_LINE)).not.toBeInTheDocument();
    });

    test('warns that a video in a chosen folder will not appear in the channel or its shows when it has shows', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" tvShowName="My Show" tvHasShows />);
      openCustomSettings();

      await user.click(screen.getByRole('combobox', { name: 'Override Destination' }));
      await user.click(within(screen.getByRole('listbox')).getByText('__Kids'));

      expect(screen.getAllByRole('alert').find((alert) => alert.textContent === REGULAR_LINE_WITH_SHOWS)).toBeDefined();
      expect(screen.queryByText(REGULAR_LINE)).not.toBeInTheDocument();
    });

    test('keeps the lines without shows when the channel has none', async () => {
      const user = userEvent.setup();
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" tvShowName="My Show" tvHasShows={false} />);

      expect(screen.getByText(EPISODE_LINE)).toBeInTheDocument();
      openCustomSettings();
      await user.click(screen.getByRole('combobox', { name: 'Override Destination' }));
      await user.click(within(screen.getByRole('listbox')).getByText('__Kids'));

      expect(screen.getByText(REGULAR_LINE)).toBeInTheDocument();
    });

    test('shows neither line without a show name', () => {
      render(<DownloadSettingsDialog {...defaultProps} mode="manual" />);
      openCustomSettings();

      expect(screen.queryByText(/Saves as an episode of/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Saves as a regular video in/)).not.toBeInTheDocument();
    });
  });
});
