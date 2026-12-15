import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { VideoEpisode } from '../../../../types/titleShows';
import { ReorganizeChange } from '../../../../types/reorganize';
import { ReorganizeRequiredError } from '../../Reorganize/reorganizeErrors';
import type { UseVideoEpisodeResult } from '../useVideoEpisode';

const mockAssign = jest.fn();
const mockHookCalls: Array<Array<string | null>> = [];
let mockState: { data: VideoEpisode | null; loading: boolean; error: string | null };

jest.mock('../useVideoEpisode', () => ({
  useVideoEpisode: (youtubeId: string | null, token: string | null) => {
    mockHookCalls.push([youtubeId, token]);
    return { ...mockState, refetch: jest.fn(), assign: mockAssign };
  },
}));

// The review: open with its change; clicks report the run started and finished.
jest.mock('../../Reorganize/ReorganizeDialog', () => ({
  __esModule: true,
  default: function MockReorganizeDialog(props: {
    open: boolean;
    change: unknown;
    onStarted?: (runId: number, change: unknown) => void;
    onFinished?: (run: unknown) => void;
    onClose: () => void;
  }) {
    const React = require('react');
    if (!props.open) return null;
    return React.createElement('div', { 'data-testid': 'reorganize-dialog' },
      React.createElement('span', { 'data-testid': 'reorganize-change' }, JSON.stringify(props.change)),
      React.createElement('button', { onClick: () => props.onStarted?.(7, props.change) }, 'start run'),
      React.createElement('button', { onClick: () => props.onFinished?.({ id: 7, status: 'completed' }) }, 'finish run'),
      React.createElement('button', { onClick: props.onClose }, 'close review'));
  },
}));

import EpisodeAssignDialog from '../EpisodeAssignDialog';

const SHOWS: VideoEpisode['shows'] = [{ id: 3, name: 'Beyblade', seasonNames: { 2: 'V-Force' } }, { id: 4, name: 'Clips', seasonNames: {} }];

function episode(classification: VideoEpisode['classification'] = null, extra: Partial<VideoEpisode> = {}): VideoEpisode {
  return { channelId: 'UC1', assignable: true, classification, shows: SHOWS, ...extra };
}

const titleEpisode = (extra = {}) => ({
  showId: 3, showName: 'Beyblade', kind: 'title' as const, status: 'assigned', season: 1, episode: 20, code: 'S01E20',
  source: 'title', notAnEpisode: false, ...extra,
});

function renderDialog(props: Partial<React.ComponentProps<typeof EpisodeAssignDialog>> = {}) {
  const onClose = jest.fn();
  const onSaved = jest.fn();
  render(
    <EpisodeAssignDialog open token="token" youtubeId="abcdefghijk" videoTitle="Ep 20" onClose={onClose} onSaved={onSaved} {...props} />
  );
  return { onClose, onSaved };
}

describe('EpisodeAssignDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHookCalls.length = 0;
    mockAssign.mockResolvedValue(undefined);
    mockState = { data: episode(), loading: false, error: null };
  });

  test('keeps Assign off while the next video loads', () => {
    mockState.data = episode(titleEpisode());
    const { rerender } = render(<EpisodeAssignDialog open token="token" youtubeId="aaaaaaaaaaa" onClose={jest.fn()} />);
    mockState = { data: null, loading: true, error: null };
    rerender(<EpisodeAssignDialog open token="token" youtubeId="bbbbbbbbbbb" onClose={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled();
  });

  test('keeps Assign off when the video could not be loaded', () => {
    mockState.data = episode(titleEpisode());
    const { rerender } = render(<EpisodeAssignDialog open token="token" youtubeId="aaaaaaaaaaa" onClose={jest.fn()} />);
    mockState = { data: null, loading: false, error: 'Failed to load the episode' };
    rerender(<EpisodeAssignDialog open token="token" youtubeId="bbbbbbbbbbb" onClose={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled();
    expect(screen.getByText('Failed to load the episode')).toBeInTheDocument();
  });

  test('starts the next video from its own episode, not the previous one\'s values', async () => {
    mockState.data = episode(titleEpisode());
    const { rerender } = render(<EpisodeAssignDialog open token="token" youtubeId="aaaaaaaaaaa" onClose={jest.fn()} />);
    await userEvent.clear(screen.getByLabelText('Episode'));
    await userEvent.type(screen.getByLabelText('Episode'), '33');
    mockState = { data: null, loading: true, error: null };
    rerender(<EpisodeAssignDialog open token="token" youtubeId="bbbbbbbbbbb" onClose={jest.fn()} />);
    mockState = { data: episode(null), loading: false, error: null };
    rerender(<EpisodeAssignDialog open token="token" youtubeId="bbbbbbbbbbb" onClose={jest.fn()} />);
    expect(screen.getByLabelText('Episode')).toHaveValue(null);
  });

  test('says where the video is now', () => {
    mockState.data = episode(titleEpisode());
    renderDialog();
    expect(screen.getByText('Now: S01E20 of Beyblade.')).toBeInTheDocument();
  });

  test.each([
    ['in no show', null, 'Now: not in a show.'],
    ['not an episode', titleEpisode({ notAnEpisode: true }), 'Now: not an episode.'],
    ['a duplicate', titleEpisode({ status: 'duplicate' }), 'Now: a duplicate in Beyblade.'],
    ['waiting for its number', titleEpisode({ status: 'pending_number', code: null }), 'Now: in Beyblade, numbered when it downloads.'],
    ['not supported', titleEpisode({ status: 'unsupported', code: null }), 'Now: matched Beyblade, but not supported yet.'],
    ['in a show without a code', titleEpisode({ code: null }), 'Now: in Beyblade.'],
  ])('says where a video %s is now', (_case, classification, text) => {
    mockState.data = episode(classification);
    renderDialog();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  test('starts from the current episode', () => {
    mockState.data = episode(titleEpisode());
    renderDialog();
    expect(screen.getByLabelText('Season')).toHaveValue(1);
    expect(screen.getByLabelText('Episode')).toHaveValue(20);
  });

  test('starts from the first show for an episode of the channel\'s own show', () => {
    mockState.data = episode(titleEpisode({ showId: 9, showName: 'Mark Rober', kind: 'channel', season: 2024, episode: 3 }));
    renderDialog();
    expect(screen.getByLabelText('Season')).toHaveValue(1);
    expect(screen.getByLabelText('Episode')).toHaveValue(null);
  });

  test('names the video', () => {
    renderDialog();
    expect(screen.getByText('Ep 20')).toBeInTheDocument();
  });

  test('assigns the chosen season and episode', async () => {
    const { onClose } = renderDialog();
    await userEvent.type(screen.getByLabelText('Episode'), '51');
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(mockAssign).toHaveBeenCalledWith({ showId: 3, season: 1, episode: 51 }));
    expect(onClose).toHaveBeenCalled();
  });

  test('reports a direct save once', async () => {
    const { onSaved } = renderDialog();
    await userEvent.type(screen.getByLabelText('Episode'), '51');
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  test('marks the video as not an episode', async () => {
    mockState.data = episode(titleEpisode());
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Not an episode' }));
    await waitFor(() => expect(mockAssign).toHaveBeenCalledWith({ notAnEpisode: true }));
  });

  test('offers "Not an episode" only for a video in one of the shows', () => {
    mockState.data = episode(null);
    renderDialog();
    expect(screen.queryByRole('button', { name: 'Not an episode' })).not.toBeInTheDocument();
  });

  test('returns a hand-numbered video to automatic classification', async () => {
    mockState.data = episode(titleEpisode({ source: 'manual' }));
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Back to automatic' }));
    await waitFor(() => expect(mockAssign).toHaveBeenCalledWith({ automatic: true }));
  });

  test('offers no way back for an automatic classification', () => {
    mockState.data = episode(titleEpisode());
    renderDialog();
    expect(screen.queryByRole('button', { name: 'Back to automatic' })).not.toBeInTheDocument();
  });

  test('refuses an episode number below 1', async () => {
    renderDialog();
    await userEvent.type(screen.getByLabelText('Episode'), '0');
    expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled();
  });

  test('assigns an upload-year season', async () => {
    renderDialog();
    await userEvent.clear(screen.getByLabelText('Season'));
    await userEvent.type(screen.getByLabelText('Season'), '2024');
    await userEvent.type(screen.getByLabelText('Episode'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(mockAssign).toHaveBeenCalledWith({ showId: 3, season: 2024, episode: 5 }));
  });

  test('refuses a season between the title and year ranges', async () => {
    renderDialog();
    await userEvent.clear(screen.getByLabelText('Season'));
    await userEvent.type(screen.getByLabelText('Season'), '200');
    await userEvent.type(screen.getByLabelText('Episode'), '5');
    expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled();
  });

  test('says which seasons can be assigned when the season is out of range', async () => {
    renderDialog();
    await userEvent.clear(screen.getByLabelText('Season'));
    await userEvent.type(screen.getByLabelText('Season'), '200');
    expect(screen.getByText('0-199, or a year 1928-2500')).toBeInTheDocument();
  });

  test('says nothing about the range for an upload-year season', async () => {
    renderDialog();
    await userEvent.clear(screen.getByLabelText('Season'));
    await userEvent.type(screen.getByLabelText('Season'), '2024');
    expect(screen.queryByText('0-199, or a year 1928-2500')).not.toBeInTheDocument();
  });

  test('names the chosen season of the show', async () => {
    renderDialog();
    await userEvent.clear(screen.getByLabelText('Season'));
    await userEvent.type(screen.getByLabelText('Season'), '2');
    expect(screen.getByText('V-Force')).toBeInTheDocument();
  });

  test('explains a channel without shows', () => {
    mockState.data = episode(null, { assignable: false, shows: [] });
    renderDialog();
    expect(screen.getByText('This video\'s channel has no shows. Add a show in Channel Settings > TV Show first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled();
  });

  test('shows the server\'s refusal', async () => {
    mockAssign.mockRejectedValueOnce(new Error('The season must be 0 to 199, or an upload year from 1928 to 2500.'));
    renderDialog();
    await userEvent.type(screen.getByLabelText('Episode'), '3');
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect(await screen.findByText('The season must be 0 to 199, or an upload year from 1928 to 2500.')).toBeInTheDocument();
  });

  describe('where the video\'s episode comes from', () => {
    test('loads the video itself when the caller passes nothing', () => {
      renderDialog();
      expect(mockHookCalls).toContainEqual(['abcdefghijk', 'token']);
    });

    test('loads nothing while closed', () => {
      renderDialog({ open: false });
      expect(mockHookCalls.every(([youtubeId]) => youtubeId === null)).toBe(true);
    });

    test('uses the caller\'s loaded episode and sends no request of its own', () => {
      const loaded: UseVideoEpisodeResult = {
        data: episode(titleEpisode({ episode: 7, code: 'S01E07' })), loading: false, error: null, refetch: jest.fn(), assign: jest.fn(),
      };
      mockState = { data: null, loading: false, error: null };
      renderDialog({ videoEpisode: loaded });
      expect(screen.getByText('Now: S01E07 of Beyblade.')).toBeInTheDocument();
      expect(mockHookCalls.every(([youtubeId]) => youtubeId === null)).toBe(true);
    });

    test('saves through the caller\'s loaded episode', async () => {
      const assign = jest.fn().mockResolvedValue(undefined);
      const loaded: UseVideoEpisodeResult = { data: episode(), loading: false, error: null, refetch: jest.fn(), assign };
      renderDialog({ videoEpisode: loaded });
      await userEvent.type(screen.getByLabelText('Episode'), '4');
      await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith({ showId: 3, season: 1, episode: 4 }));
      expect(mockAssign).not.toHaveBeenCalled();
    });

    test('starts from the loaded episode again each time it opens', async () => {
      const loaded: UseVideoEpisodeResult = {
        data: episode(titleEpisode()), loading: false, error: null, refetch: jest.fn(), assign: jest.fn(),
      };
      const { rerender } = render(<EpisodeAssignDialog open token="token" youtubeId="abcdefghijk" videoEpisode={loaded} onClose={jest.fn()} />);
      await userEvent.clear(screen.getByLabelText('Episode'));
      await userEvent.type(screen.getByLabelText('Episode'), '33');
      rerender(<EpisodeAssignDialog open={false} token="token" youtubeId="abcdefghijk" videoEpisode={loaded} onClose={jest.fn()} />);
      rerender(<EpisodeAssignDialog open token="token" youtubeId="abcdefghijk" videoEpisode={loaded} onClose={jest.fn()} />);
      expect(screen.getByLabelText('Episode')).toHaveValue(20);
    });
  });

  describe('when the file has to move', () => {
    const change: ReorganizeChange = { kind: 'titleShows', channelId: 'UC1', shows: [], overrides: [] };

    const saveNeedingMove = async (props: Partial<React.ComponentProps<typeof EpisodeAssignDialog>> = {}) => {
      mockAssign.mockRejectedValueOnce(new ReorganizeRequiredError('Review the move first.', change));
      const { onClose, onSaved } = renderDialog(props);
      await userEvent.type(screen.getByLabelText('Episode'), '3');
      await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
      return { onClose, onSaved };
    };

    test('opens the review with the change', async () => {
      await saveNeedingMove();
      expect(await screen.findByTestId('reorganize-change')).toHaveTextContent(JSON.stringify(change));
    });

    test('hides itself while the review is open', async () => {
      await saveNeedingMove();
      await screen.findByTestId('reorganize-dialog');
      expect(screen.queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
    });

    test('reports nothing saved while the review only shows the move', async () => {
      const { onSaved } = await saveNeedingMove();
      await screen.findByTestId('reorganize-dialog');
      expect(onSaved).not.toHaveBeenCalled();
    });

    test('reports the episode saved when the move starts, since the start saves it', async () => {
      const { onSaved } = await saveNeedingMove();
      await userEvent.click(await screen.findByRole('button', { name: 'start run' }));
      expect(onSaved).toHaveBeenCalledTimes(1);
    });

    test('reports it again when the move ends', async () => {
      const { onSaved } = await saveNeedingMove();
      await userEvent.click(await screen.findByRole('button', { name: 'start run' }));
      await userEvent.click(screen.getByRole('button', { name: 'finish run' }));
      expect(onSaved).toHaveBeenCalledTimes(2);
    });

    test('reports the episode saved when the move ends', async () => {
      const { onSaved } = await saveNeedingMove();
      await userEvent.click(await screen.findByRole('button', { name: 'finish run' }));
      expect(onSaved).toHaveBeenCalledTimes(1);
    });

    test('closes together with the review', async () => {
      const { onClose } = await saveNeedingMove();
      await userEvent.click(await screen.findByRole('button', { name: 'close review' }));
      expect(onClose).toHaveBeenCalled();
      expect(screen.queryByTestId('reorganize-dialog')).not.toBeInTheDocument();
    });

    test('hands the change to a parent that owns the review, and opens none of its own', async () => {
      const onReviewMove = jest.fn();
      const { onClose, onSaved } = await saveNeedingMove({ onReviewMove });
      await waitFor(() => expect(onReviewMove).toHaveBeenCalledWith(change));
      expect(onClose).toHaveBeenCalled();
      expect(onSaved).not.toHaveBeenCalled();
      expect(screen.queryByTestId('reorganize-dialog')).not.toBeInTheDocument();
    });
  });
});
