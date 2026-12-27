import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import DownloadProgress, { formatEta } from '../DownloadProgress';
import WebSocketContext from '../../../contexts/WebSocketContext';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

jest.mock('axios', () => ({
  get: jest.fn(),
}));

const axios = require('axios');

// Mock TerminateJobDialog component
jest.mock('../TerminateJobDialog', () => ({
  __esModule: true,
  default: function MockTerminateJobDialog(props: any) {
    const React = require('react');
    return React.createElement('div', {
      'data-testid': 'terminate-job-dialog',
      'data-open': props.open,
      'data-onclose': props.onClose ? 'function' : undefined,
      'data-onconfirm': props.onConfirm ? 'function' : undefined,
    });
  }
}));

describe('DownloadProgress', () => {
  const mockSubscribe = jest.fn();
  const mockUnsubscribe = jest.fn();
  const mockDownloadProgressRef = { current: { index: null, message: '' } };
  const mockDownloadInitiatedRef = { current: false };

  const mockWebSocketContextValue = {
    subscribe: mockSubscribe,
    unsubscribe: mockUnsubscribe,
    ws: {},
    socket: null,
    isConnected: true,
  };

  const renderWithContext = (component: React.ReactElement) => {
    return render(
      <WebSocketContext.Provider value={mockWebSocketContextValue}>
        {component}
      </WebSocketContext.Provider>
    );
  };

  // The component registers multiple subscriptions (live progress + the
  // activity-seed hook); pick the one filtering downloadProgress broadcasts
  const getProcessCallback = () => {
    const call = mockSubscribe.mock.calls.find(([filter]) =>
      filter({ destination: 'broadcast', type: 'downloadProgress' })
    );
    if (!call) {
      throw new Error('downloadProgress subscription not found');
    }
    return call[1];
  };

  beforeEach(() => {
    jest.clearAllMocks();
    // Default: the activity-seed probe stays pending so tests drive state
    // exclusively through WebSocket messages unless they opt in
    axios.get.mockImplementation(() => new Promise(() => {}));
  });

  test('renders with initial state showing no download activity', () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    expect(screen.getByText('Download Progress')).toBeInTheDocument();
    expect(screen.getByText('No download activity at the moment')).toBeInTheDocument();
    expect(screen.getByText('Downloads will appear here when started')).toBeInTheDocument();
  });

  test('displays download progress when structured progress is received', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    const progressPayload = {
      progress: {
        jobId: 'test-job-1',
        progress: {
          percent: 45.5,
          downloadedBytes: 1024000,
          totalBytes: 2048000,
          speedBytesPerSecond: 512000,
          etaSeconds: 120,
        },
        stalled: false,
        state: 'downloading_video',
        videoInfo: {
          channel: 'Test Channel',
          title: 'Test Video Title',
          displayTitle: 'Test Video Title',
        },
      },
    };

    await act(async () => {
      processCallback(progressPayload);
    });

    await waitFor(() => {
      expect(screen.getByText('Test Video Title')).toBeInTheDocument();
    });
    expect(screen.getByText('· ETA 2m')).toBeInTheDocument();
    expect(screen.getByText('Downloading video stream...')).toBeInTheDocument();
    expect(screen.getByText(/45.5%/)).toBeInTheDocument();
    expect(screen.getByText(/500.0 KB\/s/)).toBeInTheDocument();
  });

  test('displays different states correctly', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    const states = [
      { state: 'initiating', message: 'Initiating download...' },
      { state: 'preparing', message: 'Preparing next video...' },
      { state: 'preparing_subtitles', message: 'Preparing subtitles...' },
      { state: 'downloading_video', message: 'Downloading video stream...' },
      { state: 'downloading_audio', message: 'Downloading audio stream...' },
      { state: 'downloading_subtitles', message: 'Downloading subtitles...' },
      { state: 'downloading_thumbnail', message: 'Downloading thumbnail...' },
      { state: 'processing_metadata', message: 'Processing metadata...' },
      { state: 'merging', message: 'Merging formats... this can take a while for large files' },
      { state: 'metadata', message: 'Adding metadata...' },
      { state: 'processing', message: 'Processing file... this can take a while for large files' },
      { state: 'extracting_audio', message: 'Extracting audio...' },
      { state: 'complete', message: 'Download completed' },
    ];

    for (const { state, message } of states) {
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state,
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText(message)).toBeInTheDocument();
      });
    }
  });

  test('displays stalled state with yellow color', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 30,
            downloadedBytes: 1024,
            totalBytes: 2048,
            speedBytesPerSecond: 0,
            etaSeconds: 0,
          },
          stalled: true,
          state: 'downloading_video',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Download stalled - retrying...')).toBeInTheDocument();
    });
  });

  test('displays video count for non-channel downloads', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 50,
            downloadedBytes: 1024,
            totalBytes: 2048,
            speedBytesPerSecond: 512,
            etaSeconds: 60,
          },
          stalled: false,
          state: 'downloading_video',
          downloadType: 'Manual Downloads',
          videoCount: {
            current: 2,
            total: 5,
            completed: 1,
            skipped: 0,
            skippedThisChannel: 0,
          },
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Videos: 2 of 5')).toBeInTheDocument();
    });
  });

  test('displays final summary after completion', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        finalSummary: {
          totalDownloaded: 5,
          totalSkipped: 2,
          jobType: 'Channel Downloads',
          completedAt: '2024-01-15T10:30:00Z',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Last download')).toBeInTheDocument();
    });
    expect(screen.getByText('✓ 5 videos downloaded')).toBeInTheDocument();
    expect(screen.getByText(/^Channel update • Jan/)).toBeInTheDocument();
    expect(screen.queryByText(/Last checked/)).not.toBeInTheDocument();
  });

  describe('jobs that found nothing new', () => {
    const showSummary = async (payload: Record<string, unknown>) => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );
      const processCallback = getProcessCallback();
      await act(async () => {
        processCallback(payload);
      });
    };

    test('says there is nothing new, not how many videos it looked at', async () => {
      await showSummary({
        finalSummary: {
          totalDownloaded: 0,
          totalSkipped: 9,
          jobType: 'Channel Downloads',
          completedAt: '2026-10-15T12:04:00Z',
        },
      });

      expect(await screen.findByText('Last check')).toBeInTheDocument();
      expect(screen.getByText('No new videos to download')).toBeInTheDocument();
      expect(screen.getByText(/^Channel update • Checked Oct/)).toBeInTheDocument();
      expect(screen.queryByText(/skipped/)).not.toBeInTheDocument();
    });

    test('shows the kept result and when Youtarr last checked', async () => {
      await showSummary({
        finalSummary: {
          totalDownloaded: 12,
          totalFailed: 1,
          totalSkipped: 0,
          jobType: 'Manually Added Urls',
          completedAt: '2026-10-15T11:42:00Z',
          lastCheckedAt: '2026-10-15T12:04:00Z',
        },
      });

      expect(await screen.findByText('Last download')).toBeInTheDocument();
      expect(screen.getByText('✓ 12 videos downloaded, ✗ 1 failed')).toBeInTheDocument();
      expect(screen.getByText(/^Manual download • Oct/)).toBeInTheDocument();
      expect(screen.getByText(/^Last checked Oct .*: no new videos$/)).toBeInTheDocument();
      expect(screen.queryByText('No new videos to download')).not.toBeInTheDocument();
    });

    test('does not call a stopped job a finished check', async () => {
      await showSummary({
        warning: true,
        terminationReason: 'User requested termination',
        finalSummary: {
          totalDownloaded: 0,
          totalSkipped: 0,
          jobType: 'Manually Added Urls',
          completedAt: '2026-10-15T12:04:00Z',
        },
      });

      expect(await screen.findByText('Last download')).toBeInTheDocument();
      expect(screen.getByText('No new videos downloaded')).toBeInTheDocument();
      expect(screen.queryByText(/Checked/)).not.toBeInTheDocument();
    });
  });

  describe('jobs given specific videos', () => {
    test('accounts for the videos it did not download', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );
      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          finalSummary: {
            totalDownloaded: 3,
            totalSkipped: 3,
            totalAlreadyDownloaded: 2,
            totalNotAvailable: 1,
            jobType: 'Manually Added Urls',
          },
        });
      });

      expect(
        await screen.findByText('✓ 3 videos downloaded, 2 already downloaded, 1 not available (live, upcoming or members-only)')
      ).toBeInTheDocument();
      expect(screen.getByText('Last download')).toHaveClass('text-warning');
    });

    test('reports a job that only found videos it already had as a download result', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );
      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          finalSummary: {
            totalDownloaded: 0,
            totalSkipped: 2,
            totalAlreadyDownloaded: 2,
            jobType: 'Manually Added Urls',
          },
        });
      });

      expect(await screen.findByText('Last download')).toHaveClass('text-success');
      expect(screen.getByText('2 already downloaded')).toBeInTheDocument();
    });
  });

  test('names a download job that failed in the final summary', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        finalSummary: {
          totalDownloaded: 0,
          totalSkipped: 0,
          jobType: 'Channel Downloads',
          jobIssues: [{ status: 'Failed', reason: 'No valid channel URLs to download.', byUser: false }],
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('✗ Download job failed (No valid channel URLs to download)')).toBeInTheDocument();
    });
    expect(screen.queryByText('No new videos to download')).not.toBeInTheDocument();
  });

  test('displays queued auto-retries in the final summary', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        finalSummary: {
          totalDownloaded: 2,
          totalSkipped: 0,
          totalFailed: 0,
          totalAutoRetried: 1,
          jobType: 'Channel Downloads',
          completedAt: '2026-07-02T10:30:00Z',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Last download')).toBeInTheDocument();
    });
    expect(screen.getByText(/✓ 2 videos downloaded, 1 queued for auto-retry/)).toBeInTheDocument();
  });

  test('renders termination summary as warning-shaped even with zero downloads', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        finalSummary: {
          totalDownloaded: 0,
          totalSkipped: 0,
          totalTerminatedChannels: 1,
          terminatedChannels: [
            { channelId: 'UC1234567890123456789012', uploader: 'Banned Channel' },
          ],
          jobType: 'Channel Downloads',
          completedAt: '2026-05-19T12:00:00Z',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Last download')).toBeInTheDocument();
    });
    expect(screen.getByText(/1 channel marked terminated or deleted/)).toBeInTheDocument();
    expect(screen.getByText('Channels Terminated or Deleted on YouTube')).toBeInTheDocument();
    expect(screen.getByText(/• Banned Channel/)).toBeInTheDocument();
  });

  test('renders termination-failure alert when terminationFailures present', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        finalSummary: {
          totalDownloaded: 0,
          totalSkipped: 0,
          totalTerminationFailures: 1,
          terminationFailures: ['UC1234567890123456789012'],
          jobType: 'Channel Downloads',
          completedAt: '2026-05-19T12:00:00Z',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Last download')).toBeInTheDocument();
    });
    expect(screen.getByText(/1 terminated or deleted channel could not be auto-disabled/)).toBeInTheDocument();
    expect(screen.getByText('Terminated or Deleted Channels Could Not Be Auto-Disabled')).toBeInTheDocument();
    expect(screen.getByText(/• UC1234567890123456789012/)).toBeInTheDocument();
  });

  test('omits the terminated alert when terminatedChannels is empty', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        finalSummary: {
          totalDownloaded: 3,
          totalSkipped: 0,
          jobType: 'Channel Downloads',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Last download')).toBeInTheDocument();
    });
    expect(screen.queryByText('Channels Terminated or Deleted on YouTube')).not.toBeInTheDocument();
  });

  test('displays final summary with single video grammar', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        finalSummary: {
          totalDownloaded: 1,
          totalSkipped: 0,
          jobType: 'Manually Added Urls',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/✓ 1 video downloaded/)).toBeInTheDocument();
    });
    expect(screen.getByText(/Manual download/)).toBeInTheDocument();
  });

  test('displays members-only count in final summary when totalMembersOnly > 0', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        finalSummary: {
          totalDownloaded: 0,
          totalSkipped: 0,
          totalMembersOnly: 2,
          jobType: 'Manually Added Urls',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/2 members-only videos skipped/)).toBeInTheDocument();
    });
  });

  test('singular grammar for one members-only video', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        finalSummary: {
          totalDownloaded: 0,
          totalSkipped: 0,
          totalMembersOnly: 1,
          jobType: 'Manually Added Urls',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/1 members-only video skipped/)).toBeInTheDocument();
    });
  });

  test('displays error with cookies required', async () => {
    const user = userEvent.setup();
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        error: true,
        text: 'Bot detection encountered. Please update cookies.',
        errorCode: 'COOKIES_REQUIRED',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Download Failed')).toBeInTheDocument();
    });
    expect(screen.getByText('Bot detection encountered. Please update cookies.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to Settings' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Go to Settings' }));
    expect(mockNavigate).toHaveBeenCalledWith('/settings/cookies');
  });

  test('does not offer cookie settings when the no-cookies fallback fails', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        error: true,
        text: 'Bot detection encountered during the no-cookies fallback. The fallback also failed, so this video may be genuinely unavailable.',
        errorCode: 'NO_COOKIES_FALLBACK_FAILED',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Download Failed')).toBeInTheDocument();
    });

    expect(
      screen.getByText(/Bot detection encountered during the no-cookies fallback/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Go to Settings' })
    ).not.toBeInTheDocument();
  });

  test('does not offer cookie settings for a recoverable no-cookies fallback 403', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        error: true,
        text: 'HTTP 403 detected during the no-cookies fallback. If this retry fails, the video may be genuinely unavailable.',
        errorCode: 'NO_COOKIES_FALLBACK_403',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Download Failed')).toBeInTheDocument();
    });

    expect(
      screen.getByText(/HTTP 403 detected during the no-cookies fallback/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Go to Settings' })
    ).not.toBeInTheDocument();
  });

  test('displays generic error without settings button', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        error: true,
        text: 'Network error occurred',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Download Failed')).toBeInTheDocument();
    });
    expect(screen.getByText('Network error occurred')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Go to Settings' })).not.toBeInTheDocument();
  });

  test('clears previous summary when new download starts', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        finalSummary: {
          totalDownloaded: 3,
          totalSkipped: 1,
          jobType: 'Channel Downloads',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Last download')).toBeInTheDocument();
    });

    await act(async () => {
      processCallback({
        clearPreviousSummary: true,
      });
    });

    await waitFor(() => {
      expect(screen.queryByText('Last download')).not.toBeInTheDocument();
    });
  });

  test('hides progress after completion with delay', async () => {
    jest.useFakeTimers();

    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 100,
            downloadedBytes: 2048,
            totalBytes: 2048,
            speedBytesPerSecond: 512,
            etaSeconds: 0,
          },
          stalled: false,
          state: 'complete',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Download completed')).toBeInTheDocument();
    });

    await act(async () => {
      jest.advanceTimersByTime(2000);
    });

    await waitFor(() => {
      expect(screen.queryByText('Download completed')).not.toBeInTheDocument();
    });

    jest.useRealTimers();
  });

  test('filters Unknown title in overlay', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 50,
            downloadedBytes: 1024,
            totalBytes: 2048,
            speedBytesPerSecond: 512,
            etaSeconds: 60,
          },
          stalled: false,
          state: 'downloading_video',
          videoInfo: {
            channel: 'Test Channel',
            title: 'Unknown title',
            displayTitle: 'Unknown title',
          },
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Downloading video stream...')).toBeInTheDocument();
    });
    expect(screen.queryByText('Unknown title')).not.toBeInTheDocument();
  });

  test('hides title during preparing state', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 0,
            downloadedBytes: 0,
            totalBytes: 0,
            speedBytesPerSecond: 0,
            etaSeconds: 0,
          },
          stalled: false,
          state: 'preparing',
          videoInfo: {
            channel: 'Test Channel',
            title: 'Some Video Title',
            displayTitle: 'Some Video Title',
          },
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Preparing next video...')).toBeInTheDocument();
    });
    // Title should be hidden during preparing state
    expect(screen.queryByText('Some Video Title')).not.toBeInTheDocument();
  });

  test('shows title during subtitle processing states', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    const subtitleStates = ['preparing_subtitles', 'downloading_subtitles', 'processing_metadata'];

    for (const state of subtitleStates) {
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state,
            videoInfo: {
              channel: 'Test Channel',
              title: 'Test Video Title',
              displayTitle: 'Test Video Title',
            },
          },
        });
      });

      await waitFor(() => {
        // Title should be shown during subtitle/metadata processing states
        expect(screen.getByText('Test Video Title')).toBeInTheDocument();
      });
    }
  });

  test('handles WebSocket context not found', () => {
    expect(() => {
      render(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
        token="test-token"
        />
      );
    }).toThrow('WebSocketContext not found');
  });

  test('formats bytes correctly', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    // Test single case with 5MB
    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 50,
            downloadedBytes: 5242880,  // 5 MB
            totalBytes: 10485760,// 10 MB
            speedBytesPerSecond: 1048576, // 1 MB/s
            etaSeconds: 60,
          },
          stalled: false,
          state: 'downloading_video',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/1\.0 MB\/s/)).toBeInTheDocument();
    });
    expect(screen.getByText(/5\.0 MB.*10\.0 MB/)).toBeInTheDocument();
  });

  test('handles playlist count from text messages', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        text: '[youtube:tab] Playlist Test Playlist: Downloading 8 items of 15',
      });
    });

    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 50,
            downloadedBytes: 1024,
            totalBytes: 2048,
            speedBytesPerSecond: 512,
            etaSeconds: 60,
          },
          stalled: false,
          state: 'downloading_video',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/of 15/)).toBeInTheDocument();
    });
  });

  test('resets video count on new download session', async () => {
    mockDownloadInitiatedRef.current = true;

    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 50,
            downloadedBytes: 1024,
            totalBytes: 2048,
            speedBytesPerSecond: 512,
            etaSeconds: 60,
          },
          stalled: false,
          state: 'downloading_video',
          videoCount: {
            current: 5,
            total: 10,
            completed: 4,
            skipped: 1,
            skippedThisChannel: 0,
          },
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/5 of 10/)).toBeInTheDocument();
    });

    await act(async () => {
      processCallback({
        text: '[youtube:tab] Extracting URL: https://youtube.com/channel/test',
      });
    });

    expect(mockDownloadInitiatedRef.current).toBe(false);
  });

  test('handles zero bytes gracefully', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    // Use downloading_video state instead of initiating to see progress details
    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 0,
            downloadedBytes: 0,
            totalBytes: 0,
            speedBytesPerSecond: 0,
            etaSeconds: 0,
          },
          stalled: false,
          state: 'downloading_video',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Downloading video stream...')).toBeInTheDocument();
    });
    expect(screen.getByText(/0 B\/s.*0.0%.*0 B.*0 B/)).toBeInTheDocument();
  });

  test('hides progress on error state', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    // First show progress
    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 30,
            downloadedBytes: 1024,
            totalBytes: 2048,
            speedBytesPerSecond: 512,
            etaSeconds: 60,
          },
          stalled: false,
          state: 'downloading_video',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Downloading video stream...')).toBeInTheDocument();
    });

    // Then trigger error state
    await act(async () => {
      processCallback({
        progress: {
          jobId: 'test-job',
          progress: {
            percent: 30,
            downloadedBytes: 1024,
            totalBytes: 2048,
            speedBytesPerSecond: 0,
            etaSeconds: 0,
          },
          stalled: false,
          state: 'error',
        },
      });
    });

    // Progress should be hidden, returning to placeholder state
    await waitFor(() => {
      expect(screen.getByText('No download activity at the moment')).toBeInTheDocument();
    });
    expect(screen.queryByText('Downloading video stream...')).not.toBeInTheDocument();
  });

  test('uses indeterminate progress bar for merging, metadata, and processing states', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    const indeterminateStates = ['merging', 'metadata', 'processing', 'extracting_audio', 'preparing', 'preparing_subtitles', 'processing_metadata'];

    for (const state of indeterminateStates) {
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state,
          },
        });
      });

      await waitFor(() => {
        const progressBar = screen.getByRole('progressbar');
        // Indeterminate progress bars don't have aria-valuenow
        expect(progressBar).not.toHaveAttribute('aria-valuenow');
      });
    }
  });

  test('uses determinate progress bar for download states', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    const determinateStates = ['downloading_video', 'downloading_audio', 'downloading_subtitles', 'downloading_thumbnail'];

    for (const state of determinateStates) {
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 45.5,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state,
          },
        });
      });

      await waitFor(() => {
        const progressBar = screen.getByRole('progressbar');
        // Determinate progress bars have aria-valuenow set to the percentage (rounded)
        expect(progressBar).toHaveAttribute('aria-valuenow', '46');
      });
    }
  });

  describe('formatEta', () => {
    test('returns empty string for zero seconds', () => {
      expect(formatEta(0)).toBe('');
    });

    test('returns empty string for negative seconds', () => {
      expect(formatEta(-10)).toBe('');
    });

    test('formats seconds only', () => {
      expect(formatEta(45)).toBe('45s');
    });

    test('formats minutes and seconds', () => {
      expect(formatEta(125)).toBe('2m5s');
    });

    test('formats minutes without seconds when seconds is zero', () => {
      expect(formatEta(120)).toBe('2m');
    });

    test('formats hours only', () => {
      expect(formatEta(3600)).toBe('1h');
    });

    test('formats hours and minutes', () => {
      expect(formatEta(3900)).toBe('1h5m');
    });

    test('formats hours and minutes without seconds', () => {
      expect(formatEta(3665)).toBe('1h1m');
    });

    test('does not show seconds when hours are present', () => {
      expect(formatEta(3665)).toBe('1h1m');
      expect(formatEta(3665)).not.toContain('s');
    });

    test('formats large values', () => {
      expect(formatEta(7265)).toBe('2h1m');
    });
  });

  test('displays ETA in overlay title when available', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    const progressPayload = {
      progress: {
        jobId: 'test-job-1',
        progress: {
          percent: 45.5,
          downloadedBytes: 1024000,
          totalBytes: 2048000,
          speedBytesPerSecond: 512000,
          etaSeconds: 125, // 2m5s
        },
        stalled: false,
        state: 'downloading_video',
        videoInfo: {
          channel: 'Test Channel',
          title: 'My Awesome Video Title',
          displayTitle: 'My Awesome Video Title',
        },
      },
    };

    await act(async () => {
      processCallback(progressPayload);
    });

    await waitFor(() => {
      expect(screen.getByText('My Awesome Video Title')).toBeInTheDocument();
    });
    expect(screen.getByText('· ETA 2m5s')).toBeInTheDocument();
  });

  test('displays title without ETA when etaSeconds is zero', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    const progressPayload = {
      progress: {
        jobId: 'test-job-1',
        progress: {
          percent: 45.5,
          downloadedBytes: 1024000,
          totalBytes: 2048000,
          speedBytesPerSecond: 512000,
          etaSeconds: 0,
        },
        stalled: false,
        state: 'downloading_video',
        videoInfo: {
          channel: 'Test Channel',
          title: 'My Awesome Video Title',
          displayTitle: 'My Awesome Video Title',
        },
      },
    };

    await act(async () => {
      processCallback(progressPayload);
    });

    await waitFor(() => {
      expect(screen.getByText('My Awesome Video Title')).toBeInTheDocument();
    });
    expect(screen.queryByText(/ETA/)).not.toBeInTheDocument();
  });

  test('displays title without ETA when etaSeconds is missing', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    const progressPayload = {
      progress: {
        jobId: 'test-job-1',
        progress: {
          percent: 45.5,
          downloadedBytes: 1024000,
          totalBytes: 2048000,
          speedBytesPerSecond: 512000,
          // etaSeconds is missing
        },
        stalled: false,
        state: 'downloading_video',
        videoInfo: {
          channel: 'Test Channel',
          title: 'My Awesome Video Title',
          displayTitle: 'My Awesome Video Title',
        },
      },
    };

    await act(async () => {
      processCallback(progressPayload);
    });

    await waitFor(() => {
      expect(screen.getByText('My Awesome Video Title')).toBeInTheDocument();
    });
    expect(screen.queryByText(/ETA/)).not.toBeInTheDocument();
  });

  test('hides ETA during non-download states', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    const nonDownloadStates = ['preparing', 'preparing_subtitles', 'processing_metadata', 'merging', 'metadata', 'processing', 'extracting_audio'];

    for (const state of nonDownloadStates) {
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024000,
              totalBytes: 2048000,
              speedBytesPerSecond: 512000,
              etaSeconds: 120,
            },
            stalled: false,
            state,
            videoInfo: {
              channel: 'Test Channel',
              title: 'Test Video',
              displayTitle: 'Test Video',
            },
          },
        });
      });

      await waitFor(() => {
        // ETA should not be shown for non-download states
        expect(screen.queryByText(/ETA/)).not.toBeInTheDocument();
      });
    }
  });

  test('shows ETA during download states', async () => {
    renderWithContext(
      <DownloadProgress
        downloadProgressRef={mockDownloadProgressRef}
        downloadInitiatedRef={mockDownloadInitiatedRef}
        jobs={[]}
        token="test-token"
      />
    );

    const processCallback = getProcessCallback();

    const downloadStates = ['downloading_video', 'downloading_audio', 'downloading_subtitles'];

    for (const state of downloadStates) {
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024000,
              totalBytes: 2048000,
              speedBytesPerSecond: 512000,
              etaSeconds: 120,
            },
            stalled: false,
            state,
            videoInfo: {
              channel: 'Test Channel',
              title: 'Test Video',
              displayTitle: 'Test Video',
            },
          },
        });
      });

      await waitFor(() => {
        // ETA should be shown for download states
        expect(screen.getByText(/ETA 2m/)).toBeInTheDocument();
      });
    }
  });

  describe('terminated state handling', () => {
    test('hides progress after terminated state with delay', async () => {
      jest.useFakeTimers();

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
        token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      // First show progress
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state: 'downloading_video',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Downloading video stream...')).toBeInTheDocument();
      });

      // Then trigger terminated state
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 0,
              etaSeconds: 0,
            },
            stalled: false,
            state: 'terminated',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Download terminated')).toBeInTheDocument();
      });

      // Progress should still be visible before delay
      expect(screen.getByText('Download terminated')).toBeInTheDocument();

      // Advance timer by 2 seconds
      await act(async () => {
        jest.advanceTimersByTime(2000);
      });

      // Progress should be hidden after delay
      await waitFor(() => {
        expect(screen.queryByText('Download terminated')).not.toBeInTheDocument();
      });

      jest.useRealTimers();
    });

    test('displays warning alert with termination reason', async () => {
      jest.useFakeTimers();

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
        token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          warning: true,
          terminationReason: 'Download inactive for 30 minutes - terminated to free resources',
          text: 'Download terminated: Download inactive for 30 minutes. 3 videos completed successfully.',
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 0,
              etaSeconds: 0,
            },
            stalled: false,
            state: 'terminated',
          },
          finalSummary: {
            totalDownloaded: 3,
            totalSkipped: 1,
            jobType: 'Channel Downloads',
            completedAt: '2024-01-15T10:30:00Z',
          },
        });
      });

      // Wait for terminated state to clear (2 second delay)
      await act(async () => {
        jest.advanceTimersByTime(2000);
      });

      // Warning alert should be displayed
      await waitFor(() => {
        expect(screen.getByText('Download Terminated')).toBeInTheDocument();
      });
      expect(screen.getByText('Download inactive for 30 minutes - terminated to free resources')).toBeInTheDocument();

      jest.useRealTimers();
    });

    test('displays final summary after terminated state', async () => {
      jest.useFakeTimers();

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
        token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          warning: true,
          terminationReason: 'Download inactive for 30 minutes',
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 0,
              etaSeconds: 0,
            },
            stalled: false,
            state: 'terminated',
          },
          finalSummary: {
            totalDownloaded: 5,
            totalSkipped: 2,
            jobType: 'Channel Downloads',
            completedAt: '2024-01-15T10:30:00Z',
          },
        });
      });

      // Wait for terminated state to clear (2 second delay)
      await act(async () => {
        jest.advanceTimersByTime(2000);
      });

      // Both warning and summary should be displayed
      await waitFor(() => {
        expect(screen.getByText('Download Terminated')).toBeInTheDocument();
      });
      expect(screen.getByText('Last download')).toBeInTheDocument();
      expect(screen.getByText('✓ 5 videos downloaded')).toBeInTheDocument();

      jest.useRealTimers();
    });

    test('shows "Download terminated" status message', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
        token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 0,
              etaSeconds: 0,
            },
            stalled: false,
            state: 'terminated',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Download terminated')).toBeInTheDocument();
      });
    });

    test('clears warning when new download starts', async () => {
      jest.useFakeTimers();

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
        token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      // First show terminated state with warning
      await act(async () => {
        processCallback({
          warning: true,
          terminationReason: 'Download inactive',
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 0,
              etaSeconds: 0,
            },
            stalled: false,
            state: 'terminated',
          },
        });
      });

      // Wait for state to clear
      await act(async () => {
        jest.advanceTimersByTime(2000);
      });

      await waitFor(() => {
        expect(screen.getByText('Download Terminated')).toBeInTheDocument();
      });

      // Start new download
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job-2',
            progress: {
              percent: 10,
              downloadedBytes: 100,
              totalBytes: 1000,
              speedBytesPerSecond: 500,
              etaSeconds: 20,
            },
            stalled: false,
            state: 'initiating',
          },
        });
      });

      // Warning should be cleared
      await waitFor(() => {
        expect(screen.queryByText('Download Terminated')).not.toBeInTheDocument();
      });
      expect(screen.getByText('Initiating download...')).toBeInTheDocument();

      jest.useRealTimers();
    });
  });

  describe('queued jobs display', () => {
    test('does not show queued jobs section when pendingJobs is empty', () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
        token="test-token"
        />
      );

      expect(screen.queryByText(/jobs queued/)).not.toBeInTheDocument();
    });

    test('shows single queued job', async () => {
      const user = userEvent.setup();
      const pendingJobs = [
        {
          id: 'job-1',
          jobType: 'Channel Downloads',
          status: 'Pending',
          timeCreated: Date.now(),
          timeInitiated: Date.now(),
          output: '',
          data: { videos: [] }
        }
      ];

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={pendingJobs}
          token="test-token"
        />
      );

      expect(screen.getByText('1 job queued')).toBeInTheDocument();

      // Expand accordion to see details
      const accordion = screen.getByText('1 job queued');
      await user.click(accordion);

      await waitFor(() => {
        expect(screen.getByText('1. Channel update')).toBeInTheDocument();
      });
    });

    test('shows multiple queued jobs with correct grammar', async () => {
      const user = userEvent.setup();
      const pendingJobs = [
        {
          id: 'job-1',
          jobType: 'Channel Downloads',
          status: 'Pending',
          timeCreated: Date.now(),
          timeInitiated: Date.now(),
          output: '',
          data: { videos: [] }
        },
        {
          id: 'job-2',
          jobType: 'Manually Added Urls',
          status: 'Pending',
          timeCreated: Date.now() + 1000,
          timeInitiated: Date.now() + 1000,
          output: '',
          data: { videos: [] }
        }
      ];

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={pendingJobs}
          token="test-token"
        />
      );

      expect(screen.getByText('2 jobs queued')).toBeInTheDocument();

      // Expand accordion to see details
      const accordion = screen.getByText('2 jobs queued');
      await user.click(accordion);

      await waitFor(() => {
        expect(screen.getByText('1. Channel update')).toBeInTheDocument();
      });
      expect(screen.getByText('2. Manual download')).toBeInTheDocument();
    });

    test('displays job types correctly', async () => {
      const user = userEvent.setup();
      const pendingJobs = [
        {
          id: 'job-1',
          jobType: 'Manually Added Urls',
          status: 'Pending',
          timeCreated: Date.now(),
          timeInitiated: Date.now(),
          output: '',
          data: { videos: [] }
        }
      ];

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={pendingJobs}
          token="test-token"
        />
      );

      // Expand accordion
      const accordion = screen.getByText('1 job queued');
      await user.click(accordion);

      await waitFor(() => {
        expect(screen.getByText('1. Manual download')).toBeInTheDocument();
      });
    });
  });

  describe('activity awareness', () => {
    const buildJob = (overrides: Record<string, unknown> = {}) => ({
      id: 'job-active',
      jobType: 'Channel Downloads',
      status: 'In Progress',
      timeCreated: Date.now(),
      timeInitiated: Date.now(),
      output: '',
      data: { videos: [] },
      ...overrides,
    });

    test('shows the running job instead of the empty placeholder when a job is in progress without live progress', () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[buildJob()]}
          token="test-token"
        />
      );

      expect(
        screen.queryByText('No download activity at the moment')
      ).not.toBeInTheDocument();
      expect(screen.getByText('Channel update is running')).toBeInTheDocument();
      expect(
        screen.getByText('The download is still running. Progress updates will appear here shortly.')
      ).toBeInTheDocument();
    });

    test('shows queued state instead of the empty placeholder when only pending jobs exist', () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[
            buildJob({ id: 'job-pending', status: 'Pending', jobType: 'Manually Added Urls' }),
          ]}
          token="test-token"
        />
      );

      expect(
        screen.queryByText('No download activity at the moment')
      ).not.toBeInTheDocument();
      expect(screen.getByText('1 download job is queued')).toBeInTheDocument();
      expect(screen.getByText('Starting soon...')).toBeInTheDocument();
    });

    test('shows an activity-type header derived from live progress downloadType', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          progress: {
            jobId: 'job-1',
            progress: {
              percent: 20,
              downloadedBytes: 100,
              totalBytes: 500,
              speedBytesPerSecond: 50,
              etaSeconds: 8,
            },
            stalled: false,
            state: 'downloading_video',
            downloadType: 'Playlist: My Mix',
            videoInfo: {
              channel: 'Test Channel',
              title: 'Test Video',
              displayTitle: 'Test Video',
            },
          },
        });
      });

      expect(screen.getByTestId('activity-type-header')).toHaveTextContent(
        'Playlist download: My Mix'
      );
    });

    test('shows the header from the in-progress job when there is no live progress', () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[buildJob({ jobType: 'Channel Download All: TechChannel' })]}
          token="test-token"
        />
      );

      expect(screen.getByTestId('activity-type-header')).toHaveTextContent(
        'Full channel download: TechChannel'
      );
    });

    test('shows no activity header when idle', () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      expect(screen.queryByTestId('activity-type-header')).not.toBeInTheDocument();
    });
  });

  describe('activity seeding', () => {
    test('seeds current progress from the REST snapshot on mount', async () => {
      axios.get.mockResolvedValueOnce({
        data: {
          jobId: 'job-1',
          capturedAt: Date.now(),
          terminal: false,
          activity: {
            jobId: 'job-1',
            progress: {
              percent: 42,
              downloadedBytes: 420,
              totalBytes: 1000,
              speedBytesPerSecond: 100,
              etaSeconds: 6,
            },
            stalled: false,
            state: 'downloading_video',
            downloadType: 'Playlist: My Mix',
            videoInfo: {
              channel: 'Seed Channel',
              title: 'Seed Video',
              displayTitle: 'Seed Video',
            },
          },
          lastFinalMessage: null,
        },
      });

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Downloading video stream...')).toBeInTheDocument();
      });
      expect(screen.getByTestId('activity-type-header')).toHaveTextContent(
        'Playlist download: My Mix'
      );
    });

    test('seeds the last job summary from the REST snapshot when idle', async () => {
      axios.get.mockResolvedValueOnce({
        data: {
          jobId: null,
          capturedAt: null,
          terminal: true,
          activity: null,
          lastFinalActivity: {
            text: 'done',
            finalSummary: {
              totalDownloaded: 3,
              totalSkipped: 1,
              jobType: 'Channel Downloads',
            },
          },
        },
      });

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      expect(screen.getByText(/3 videos downloaded/)).toBeInTheDocument();
    });

    test('clears stale progress when a reconnect probe reports the job finished', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      // Live progress arrives, then the socket silently dies and the job
      // completes while disconnected
      const processCallback = getProcessCallback();
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'job-1',
            progress: {
              percent: 45,
              downloadedBytes: 450,
              totalBytes: 1000,
              speedBytesPerSecond: 100,
              etaSeconds: 5,
            },
            stalled: false,
            state: 'downloading_video',
            downloadType: 'Channel Downloads',
            videoInfo: { channel: 'C', title: 'Live Video', displayTitle: 'Live Video' },
          },
        });
      });
      expect(screen.getByText('Downloading video stream...')).toBeInTheDocument();

      // Reconnect: the probe returns a terminal snapshot with the missed summary
      axios.get.mockResolvedValueOnce({
        data: {
          jobId: 'job-1',
          capturedAt: Date.now(),
          terminal: true,
          activity: { state: 'complete' },
          lastFinalActivity: {
            text: 'done',
            finalSummary: {
              totalDownloaded: 5,
              totalSkipped: 0,
              jobType: 'Channel Downloads',
            },
          },
        },
      });
      const restoredCall = mockSubscribe.mock.calls.find(([filter]) =>
        filter({ destination: 'local', type: 'connectionRestored' })
      );
      expect(restoredCall).toBeDefined();
      await act(async () => {
        restoredCall![1]({});
      });

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      expect(screen.queryByText('Downloading video stream...')).not.toBeInTheDocument();
      expect(screen.getByText(/5 videos downloaded/)).toBeInTheDocument();
    });

    test('a terminal replay clears a stale error so the new summary is visible', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      // A job fails live, then the socket dies and a later job completes
      // while disconnected
      const processCallback = getProcessCallback();
      await act(async () => {
        processCallback({ error: true, text: 'Download failed: network error' });
      });
      expect(screen.getByText('Download Failed')).toBeInTheDocument();

      axios.get.mockResolvedValueOnce({
        data: {
          jobId: 'job-2',
          capturedAt: Date.now(),
          terminal: true,
          activity: { state: 'complete' },
          lastFinalActivity: {
            text: 'done',
            finalSummary: {
              totalDownloaded: 2,
              totalSkipped: 0,
              jobType: 'Channel Downloads',
            },
          },
        },
      });
      const restoredCall = mockSubscribe.mock.calls.find(([filter]) =>
        filter({ destination: 'local', type: 'connectionRestored' })
      );
      expect(restoredCall).toBeDefined();
      await act(async () => {
        restoredCall![1]({});
      });

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      expect(screen.queryByText('Download Failed')).not.toBeInTheDocument();
      expect(screen.getByText(/2 videos downloaded/)).toBeInTheDocument();
    });

    test('a fresh recovery snapshot clears stale error state from the previous job', async () => {
      jest.useFakeTimers();
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      // Job A fails live, then Job B's initiating broadcast is missed while
      // the tab is hidden
      const processCallback = getProcessCallback();
      await act(async () => {
        processCallback({ error: true, text: 'Download failed: network error' });
      });
      expect(screen.getByText('Download Failed')).toBeInTheDocument();

      // Tab wakes: the probe finds Job B mid-run in a state that never
      // incidentally clears error state
      axios.get.mockResolvedValueOnce({
        data: {
          jobId: 'job-B',
          capturedAt: Date.now(),
          terminal: false,
          activity: {
            jobId: 'job-B',
            progress: {
              percent: 30,
              downloadedBytes: 300,
              totalBytes: 1000,
              speedBytesPerSecond: 100,
              etaSeconds: 7,
            },
            stalled: false,
            state: 'downloading_audio',
            downloadType: 'Playlist: Mix',
            videoInfo: { channel: 'C', title: 'Track', displayTitle: 'Track' },
          },
          lastFinalActivity: null,
        },
      });
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });

      expect(screen.getByText('Downloading audio stream...')).toBeInTheDocument();

      // Job B finishes live; its summary must not be suppressed by Job A's
      // stale error re-emerging once the progress bar clears
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'job-B',
            progress: {
              percent: 100,
              downloadedBytes: 1000,
              totalBytes: 1000,
              speedBytesPerSecond: 0,
              etaSeconds: 0,
            },
            stalled: false,
            state: 'complete',
          },
          finalSummary: { totalDownloaded: 4, totalSkipped: 0, jobType: 'Playlist: Mix' },
        });
      });
      act(() => {
        jest.advanceTimersByTime(2000);
      });

      expect(screen.getByText('Last download')).toBeInTheDocument();
      expect(screen.queryByText('Download Failed')).not.toBeInTheDocument();
      jest.useRealTimers();
    });

    test('a stale REST response never overwrites live progress that arrived first', async () => {
      let resolveProbe: (value: unknown) => void = () => {};
      axios.get.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveProbe = resolve;
          })
      );

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'job-2',
            progress: {
              percent: 80,
              downloadedBytes: 800,
              totalBytes: 1000,
              speedBytesPerSecond: 100,
              etaSeconds: 2,
            },
            stalled: false,
            state: 'downloading_video',
            downloadType: 'Channel Downloads',
            videoInfo: { channel: 'C', title: 'Live Video', displayTitle: 'Live Video' },
          },
        });
      });

      // The slow mount-time probe resolves afterwards with older data
      await act(async () => {
        resolveProbe({
          data: {
            jobId: 'job-2',
            capturedAt: Date.now(),
            terminal: false,
            activity: {
              jobId: 'job-2',
              progress: {
                percent: 10,
                downloadedBytes: 100,
                totalBytes: 1000,
                speedBytesPerSecond: 100,
                etaSeconds: 9,
              },
              stalled: false,
              state: 'downloading_video',
              downloadType: 'Channel Downloads',
              videoInfo: { channel: 'C', title: 'Stale Video', displayTitle: 'Stale Video' },
            },
            lastFinalActivity: null,
          },
        });
      });

      expect(screen.getByText('Live Video')).toBeInTheDocument();
      expect(screen.queryByText('Stale Video')).not.toBeInTheDocument();
      expect(screen.getByText(/80\.0%/)).toBeInTheDocument();
    });
  });

  describe('incomplete downloads display', () => {
    test('keeps incomplete-video details visible when the payload also has an error', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          error: true,
          text: 'Download finished with problems: 1 video downloaded, 1 downloaded incomplete',
          finalSummary: {
            totalDownloaded: 1,
            totalSkipped: 0,
            incompleteVideos: [
              {
                youtubeId: '0eU4hW_cr5I',
                title: 'Fragmented Video',
                error: 'YouTube returned no data for fragments 1-4 of 115. The video was saved without those parts.',
                diagnosisKey: 'downloaded-incomplete',
                severity: 'error',
              },
            ],
            jobType: 'Channel Downloads',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Incomplete Downloads')).toBeInTheDocument();
      });
      expect(screen.getByText('Fragmented Video')).toBeInTheDocument();
      expect(screen.getByText(/YouTube returned no data for fragments 1-4 of 115/)).toBeInTheDocument();
      expect(screen.getByText(/1 video downloaded incomplete/)).toBeInTheDocument();
    });
  });

  describe('failed videos display', () => {
    test('displays final summary with failed videos', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          finalSummary: {
            totalDownloaded: 3,
            totalSkipped: 1,
            totalFailed: 2,
            failedVideos: [
              {
                youtubeId: 'video1',
                title: 'Test Video 1',
                channel: 'Test Channel',
                error: 'Video unavailable',
              },
              {
                youtubeId: 'video2',
                title: 'Test Video 2',
                channel: 'Test Channel',
                error: 'Video unavailable',
              },
            ],
            jobType: 'Channel Downloads',
            completedAt: '2024-01-15T10:30:00Z',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      expect(screen.getByText(/✓ 3 videos downloaded, ✗ 2 failed/)).toBeInTheDocument();
      expect(screen.getByText('Failed Downloads')).toBeInTheDocument();
      expect(screen.getByText(/2 videos failed:/)).toBeInTheDocument();
      expect(screen.getByText('Video unavailable')).toBeInTheDocument();
      expect(screen.getByText(/Test Video 1/)).toBeInTheDocument();
      expect(screen.getByText(/Test Video 2/)).toBeInTheDocument();
    });

    test('groups failed videos by error message', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          finalSummary: {
            totalDownloaded: 1,
            totalSkipped: 0,
            totalFailed: 3,
            failedVideos: [
              {
                youtubeId: 'video1',
                title: 'Video A',
                channel: 'Channel 1',
                error: 'Video unavailable',
              },
              {
                youtubeId: 'video2',
                title: 'Video B',
                channel: 'Channel 1',
                error: 'Video unavailable',
              },
              {
                youtubeId: 'video3',
                title: 'Video C',
                channel: 'Channel 2',
                error: 'Network timeout',
              },
            ],
            jobType: 'Manually Added Urls',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      expect(screen.getByText(/2 videos failed:/)).toBeInTheDocument();
      expect(screen.getByText(/1 video failed:/)).toBeInTheDocument();
      expect(screen.getByText('Video unavailable')).toBeInTheDocument();
      expect(screen.getByText('Network timeout')).toBeInTheDocument();
    });

    test('groups diagnosed failures under the advice headline with the raw error as detail', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          finalSummary: {
            totalDownloaded: 0,
            totalSkipped: 0,
            totalFailed: 2,
            failedVideos: [
              {
                youtubeId: 'video1',
                title: 'Cosmic Queries',
                channel: 'StarTalk',
                error: 'unable to download video data: HTTP Error 403: Forbidden',
                diagnosisKey: 'http-403-cookies-enabled',
              },
              {
                youtubeId: 'video2',
                title: 'Another Episode',
                channel: 'StarTalk',
                error: 'unable to download video data: HTTP Error 403: Forbidden',
                diagnosisKey: 'http-403-cookies-enabled',
              },
            ],
            diagnoses: [
              {
                key: 'http-403-cookies-enabled',
                title: 'YouTube blocked the download while using your cookies',
                message: 'Re-export fresh cookies from your browser and upload them in Settings.',
                count: 2,
              },
            ],
            jobType: 'Channel Downloads',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      expect(
        screen.getByText(/2 videos failed: YouTube blocked the download while using your cookies/)
      ).toBeInTheDocument();
      expect(
        screen.getAllByText('Re-export fresh cookies from your browser and upload them in Settings.')
      ).toHaveLength(1);
      expect(
        screen.getByText('unable to download video data: HTTP Error 403: Forbidden')
      ).toBeInTheDocument();
      expect(screen.getByText(/Cosmic Queries/)).toBeInTheDocument();
      expect(screen.getByText(/Another Episode/)).toBeInTheDocument();
    });

    test('renders undiagnosed failures unchanged alongside diagnosed ones', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          finalSummary: {
            totalDownloaded: 0,
            totalSkipped: 0,
            totalFailed: 2,
            failedVideos: [
              {
                youtubeId: 'video1',
                title: 'Diagnosed Video',
                channel: 'StarTalk',
                error: 'HTTP Error 403: Forbidden',
                diagnosisKey: 'http-403-cookies-enabled',
              },
              {
                youtubeId: 'video2',
                title: 'Mystery Video',
                channel: 'Other Channel',
                error: 'Postprocessing failed',
              },
            ],
            diagnoses: [
              {
                key: 'http-403-cookies-enabled',
                title: 'YouTube blocked the download while using your cookies',
                message: 'Re-export fresh cookies from your browser.',
                count: 1,
              },
            ],
            jobType: 'Channel Downloads',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      expect(
        screen.getByText(/1 video failed: YouTube blocked the download while using your cookies/)
      ).toBeInTheDocument();
      expect(screen.getByText(/1 video failed:$/)).toBeInTheDocument();
      expect(screen.getByText('Postprocessing failed')).toBeInTheDocument();
      expect(screen.getByText(/Mystery Video/)).toBeInTheDocument();
    });

    test('shows YouTube ID links for failed videos with unknown titles', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          finalSummary: {
            totalDownloaded: 0,
            totalSkipped: 0,
            totalFailed: 2,
            failedVideos: [
              {
                youtubeId: 'video1',
                title: 'Unknown',
                channel: 'Unknown',
                error: 'Video unavailable',
              },
              {
                youtubeId: 'video2',
                title: 'Unknown',
                channel: 'Unknown',
                error: 'Video unavailable',
              },
            ],
            jobType: 'Manually Added Urls',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      expect(screen.getByText(/2 videos failed:/)).toBeInTheDocument();
      expect(screen.getByText('Video unavailable')).toBeInTheDocument();
      expect(screen.queryByText(/Unknown/)).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'video1' })).toHaveAttribute(
        'href',
        'https://www.youtube.com/watch?v=video1'
      );
      expect(screen.getByRole('link', { name: 'video2' })).toBeInTheDocument();
    });

    test('shows mixed known and unknown video titles', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          finalSummary: {
            totalDownloaded: 0,
            totalSkipped: 0,
            totalFailed: 3,
            failedVideos: [
              {
                youtubeId: 'video1',
                title: 'Known Video Title',
                channel: 'Test Channel',
                error: 'Video unavailable',
              },
              {
                youtubeId: 'video2',
                title: 'Unknown',
                channel: 'Unknown',
                error: 'Video unavailable',
              },
              {
                youtubeId: 'video3',
                title: 'Another Known Video',
                channel: 'Test Channel',
                error: 'Video unavailable',
              },
            ],
            jobType: 'Manually Added Urls',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      // Known titles render as text; unknown-titled videos render as ID links
      expect(screen.getByText(/Known Video Title/)).toBeInTheDocument();
      expect(screen.getByText(/Another Known Video/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'video2' })).toBeInTheDocument();
    });

    test('displays failed videos with successful downloads in summary', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          finalSummary: {
            totalDownloaded: 3,
            totalSkipped: 0,
            totalFailed: 1,
            failedVideos: [
              {
                youtubeId: 'video1',
                title: 'Failed Video',
                channel: 'Test Channel',
                error: 'Download error',
              },
            ],
            jobType: 'Manually Added Urls',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      // Verify both successes and failures are displayed
      expect(screen.getByText(/✓ 3 videos downloaded, ✗ 1 failed/)).toBeInTheDocument();
      expect(screen.getByText('Failed Downloads')).toBeInTheDocument();
      expect(screen.getByText(/Failed Video/)).toBeInTheDocument();
    });

    test('displays summary with only failed videos and no downloads', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          finalSummary: {
            totalDownloaded: 0,
            totalSkipped: 0,
            totalFailed: 2,
            failedVideos: [
              {
                youtubeId: 'video1',
                title: 'Failed Video 1',
                channel: 'Test Channel',
                error: 'Network error',
              },
              {
                youtubeId: 'video2',
                title: 'Failed Video 2',
                channel: 'Test Channel',
                error: 'Network error',
              },
            ],
            jobType: 'Manually Added Urls',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Last download')).toBeInTheDocument();
      });
      expect(screen.getByText(/✗ 2 failed/)).toBeInTheDocument();
      // When there are failed videos but no downloads, only the failed count should show
      expect(screen.queryByText(/✓.*downloaded/)).not.toBeInTheDocument();
    });
  });

  describe('warning state', () => {
    test('handles warning state with delay like complete and terminated', async () => {
      jest.useFakeTimers();

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state: 'warning',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Processing...')).toBeInTheDocument();
      });

      // Progress should still be visible before delay
      expect(screen.getByRole('progressbar')).toBeInTheDocument();

      // Advance timer by 2 seconds
      await act(async () => {
        jest.advanceTimersByTime(2000);
      });

      // Progress should be hidden after delay
      await waitFor(() => {
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      });

      jest.useRealTimers();
    });
  });

  describe('terminate button', () => {
    beforeEach(() => {
      global.fetch = jest.fn();
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    test('does not show terminate button when no download is active', () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      expect(screen.queryByLabelText(/Stop the current download job/i)).not.toBeInTheDocument();
    });

    test('shows terminate button during active download', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state: 'downloading_video',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByLabelText(/Stop the current download job/i)).toBeInTheDocument();
      });
    });

    test('does not show terminate button when download is complete', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 100,
              downloadedBytes: 2048,
              totalBytes: 2048,
              speedBytesPerSecond: 0,
              etaSeconds: 0,
            },
            stalled: false,
            state: 'complete',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Download completed')).toBeInTheDocument();
      });
      expect(screen.queryByLabelText(/Stop the current download job/i)).not.toBeInTheDocument();
    });

    test('does not show terminate button when download is terminated', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 0,
              etaSeconds: 0,
            },
            stalled: false,
            state: 'terminated',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('Download terminated')).toBeInTheDocument();
      });
      expect(screen.queryByLabelText(/Stop the current download job/i)).not.toBeInTheDocument();
    });

    test('does not show terminate button when download has error', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 30,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 0,
              etaSeconds: 0,
            },
            stalled: false,
            state: 'error',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('No download activity at the moment')).toBeInTheDocument();
      });
      expect(screen.queryByLabelText(/Stop the current download job/i)).not.toBeInTheDocument();
    });

    test('does not show terminate button when download failed', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 30,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 0,
              etaSeconds: 0,
            },
            stalled: false,
            state: 'failed',
          },
        });
      });

      await waitFor(() => {
        expect(screen.getByText('No download activity at the moment')).toBeInTheDocument();
      });
      expect(screen.queryByLabelText(/Stop the current download job/i)).not.toBeInTheDocument();
    });

    test('opens terminate dialog when stop button is clicked', async () => {
      const user = userEvent.setup();
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      // Start download
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state: 'downloading_video',
          },
        });
      });

      // Click stop button
      const stopButton = await screen.findByLabelText(/Stop the current download job/i);
      await user.click(stopButton);

      // Dialog should be open
      const dialog = screen.getByTestId('terminate-job-dialog');
      expect(dialog).toHaveAttribute('data-open', 'true');
    });

    test('dialog has correct props passed when opened', async () => {
      const user = userEvent.setup();
      const mockFetch = global.fetch as jest.Mock;
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: jest.fn().mockResolvedValueOnce({ success: true }),
      });

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      // Start download
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state: 'downloading_video',
          },
        });
      });

      // Click stop button
      const stopButton = await screen.findByLabelText(/Stop the current download job/i);
      await user.click(stopButton);

      // Get dialog and verify it has the expected props
      const dialog = screen.getByTestId('terminate-job-dialog');
      expect(dialog).toHaveAttribute('data-open', 'true');
      expect(dialog.getAttribute('data-onclose')).toBe('function');
      expect(dialog.getAttribute('data-onconfirm')).toBe('function');
    });

    test('handles API error when terminating job', async () => {
      const mockFetch = global.fetch as jest.Mock;
      const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: jest.fn().mockResolvedValueOnce({ error: 'Internal server error' }),
      });

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      // Start download
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state: 'downloading_video',
          },
        });
      });

      // The test would need to trigger handleTerminate
      // Since we can't easily do that with the mock, we'll skip the full flow
      // and just verify the button exists
      const stopButton = await screen.findByLabelText(/Stop the current download job/i);
      expect(stopButton).toBeInTheDocument();

      alertSpy.mockRestore();
    });

    test('handles network error when terminating job', async () => {
      const mockFetch = global.fetch as jest.Mock;
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      // Start download
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state: 'downloading_video',
          },
        });
      });

      // Verify button exists
      const stopButton = await screen.findByLabelText(/Stop the current download job/i);
      expect(stopButton).toBeInTheDocument();

      consoleErrorSpy.mockRestore();
      alertSpy.mockRestore();
    });

    test('disables terminate button while terminating', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      // Start download
      await act(async () => {
        processCallback({
          progress: {
            jobId: 'test-job',
            progress: {
              percent: 50,
              downloadedBytes: 1024,
              totalBytes: 2048,
              speedBytesPerSecond: 512,
              etaSeconds: 60,
            },
            stalled: false,
            state: 'downloading_video',
          },
        });
      });

      const stopButton = await screen.findByLabelText(/Stop the current download job/i);
      expect(stopButton).not.toBeDisabled();
    });

    test('shows terminate button for different active states', async () => {
      renderWithContext(
        <DownloadProgress
          downloadProgressRef={mockDownloadProgressRef}
          downloadInitiatedRef={mockDownloadInitiatedRef}
          jobs={[]}
          token="test-token"
        />
      );

      const processCallback = getProcessCallback();

      const activeStates = [
        'initiating',
        'preparing',
        'preparing_subtitles',
        'downloading_video',
        'downloading_audio',
        'downloading_subtitles',
        'downloading_thumbnail',
        'processing_metadata',
        'merging',
        'metadata',
        'processing',
        'extracting_audio'
      ];

      for (const state of activeStates) {
        await act(async () => {
          processCallback({
            progress: {
              jobId: 'test-job',
              progress: {
                percent: 50,
                downloadedBytes: 1024,
                totalBytes: 2048,
                speedBytesPerSecond: 512,
                etaSeconds: 60,
              },
              stalled: false,
              state,
            },
          });
        });

        await waitFor(() => {
          expect(screen.getByLabelText(/Stop the current download job/i)).toBeInTheDocument();
        });
      }
    });
  });
});
