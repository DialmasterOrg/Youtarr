import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { VideoEpisode } from '../../../../../types/titleShows';

jest.mock('axios', () => ({
  get: jest.fn(),
  put: jest.fn(),
}));

const axios = require('axios');

// The move review: clicks report its run started and finished.
jest.mock('../../../Reorganize/ReorganizeDialog', () => ({
  __esModule: true,
  default: function MockReorganizeDialog(props: {
    open: boolean;
    change: unknown;
    onStarted?: (runId: number, change: unknown) => void;
    onFinished?: (run: unknown) => void;
  }) {
    const React = require('react');
    if (!props.open) return null;
    return React.createElement('div', null,
      React.createElement('button', { onClick: () => props.onStarted?.(7, props.change) }, 'start run'),
      React.createElement('button', { onClick: () => props.onFinished?.({ id: 7, status: 'completed' }) }, 'finish run'));
  },
}));

import VideoEpisodeSection from '../VideoEpisodeSection';

const URL = '/api/videos/abcdefghijk/episode';
const SHOWS = [{ id: 3, name: 'Beyblade', seasonNames: {} }];

function answer(data: VideoEpisode) {
  axios.get.mockResolvedValue({ data });
}

function episodeGets(): number {
  return axios.get.mock.calls.filter(([url]: [string]) => url === URL).length;
}

describe('VideoEpisodeSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('shows nothing for a channel without shows', async () => {
    answer({ channelId: 'UC1', assignable: false, classification: null, shows: [] });
    const { container } = render(<VideoEpisodeSection open token="token" youtubeId="abcdefghijk" title="T" />);
    await waitFor(() => expect(axios.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  test('asks nothing while the modal is closed', () => {
    render(<VideoEpisodeSection open={false} token="token" youtubeId="abcdefghijk" title="T" />);
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('names the episode of a title show', async () => {
    answer({
      channelId: 'UC1', assignable: true, shows: SHOWS,
      classification: { showId: 3, showName: 'Beyblade', kind: 'title', status: 'assigned', season: 1, episode: 20, code: 'S01E20', source: 'title', notAnEpisode: false },
    });
    render(<VideoEpisodeSection open token="token" youtubeId="abcdefghijk" title="T" />);
    expect(await screen.findByText('S01E20 of Beyblade')).toBeInTheDocument();
  });

  test.each([
    ['not an episode', { notAnEpisode: true }, 'Not an episode'],
    ['a duplicate', { status: 'duplicate' }, 'Duplicate in Beyblade'],
    ['waiting for its number', { status: 'pending_number', code: null }, 'Beyblade, numbered when it downloads'],
    ['not supported', { status: 'unsupported', code: null }, 'Beyblade (not supported yet)'],
    ['in a show without a code', { code: null }, 'Beyblade'],
  ])('names a video that is %s', async (_case, extra, text) => {
    answer({
      channelId: 'UC1', assignable: true, shows: SHOWS,
      classification: {
        showId: 3, showName: 'Beyblade', kind: 'title', status: 'assigned', season: 1, episode: 20, code: 'S01E20', source: 'title',
        notAnEpisode: false, ...extra,
      },
    });
    render(<VideoEpisodeSection open token="token" youtubeId="abcdefghijk" title="T" />);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  test('says when a video is in no show', async () => {
    answer({ channelId: 'UC1', assignable: true, shows: SHOWS, classification: null });
    render(<VideoEpisodeSection open token="token" youtubeId="abcdefghijk" title="T" />);
    expect(await screen.findByText('Not in a show')).toBeInTheDocument();
  });

  test('opens the assign dialog without asking for the episode again', async () => {
    answer({ channelId: 'UC1', assignable: true, shows: SHOWS, classification: null });
    render(<VideoEpisodeSection open token="token" youtubeId="abcdefghijk" title="T" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change episode...' }));
    expect(await screen.findByRole('button', { name: 'Assign' })).toBeInTheDocument();
    expect(episodeGets()).toBe(1);
  });

  test('changes the episode, reloads it and tells its page', async () => {
    answer({ channelId: 'UC1', assignable: true, shows: SHOWS, classification: null });
    axios.put.mockResolvedValueOnce({ data: { channelId: 'UC1', assignable: true, shows: SHOWS, classification: null } });
    const onChanged = jest.fn();
    render(<VideoEpisodeSection open token="token" youtubeId="abcdefghijk" title="T" onChanged={onChanged} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change episode...' }));
    await userEvent.type(screen.getByLabelText('Episode'), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('abcdefghijk'));
    expect(axios.put).toHaveBeenCalledWith(URL, { showId: 3, season: 1, episode: 4 }, { headers: { 'x-access-token': 'token' } });
    await waitFor(() => expect(episodeGets()).toBe(2));
  });

  test('tells its page once the move a change needed has ended', async () => {
    answer({ channelId: 'UC1', assignable: true, shows: SHOWS, classification: null });
    const change = { kind: 'titleShows', channelId: 'UC1', shows: [], overrides: [] };
    axios.put.mockRejectedValueOnce({ response: { status: 409, data: { error: 'Review', code: 'REORGANIZE_REQUIRED', change } } });
    const onChanged = jest.fn();
    render(<VideoEpisodeSection open token="token" youtubeId="abcdefghijk" title="T" onChanged={onChanged} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change episode...' }));
    await userEvent.type(screen.getByLabelText('Episode'), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    const finish = await screen.findByRole('button', { name: 'finish run' });
    expect(onChanged).not.toHaveBeenCalled();
    await userEvent.click(finish);
    expect(onChanged).toHaveBeenCalledWith('abcdefghijk');
  });

  test('reads the episode again and tells its page when the move starts, and again when it ends', async () => {
    answer({ channelId: 'UC1', assignable: true, shows: SHOWS, classification: null });
    const change = { kind: 'titleShows', channelId: 'UC1', shows: [], overrides: [] };
    axios.put.mockRejectedValueOnce({ response: { status: 409, data: { error: 'Review', code: 'REORGANIZE_REQUIRED', change } } });
    const onChanged = jest.fn();
    render(<VideoEpisodeSection open token="token" youtubeId="abcdefghijk" title="T" onChanged={onChanged} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change episode...' }));
    await userEvent.type(screen.getByLabelText('Episode'), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));

    await userEvent.click(await screen.findByRole('button', { name: 'start run' }));

    await waitFor(() => expect(episodeGets()).toBe(2));
    expect(onChanged).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: 'finish run' }));

    await waitFor(() => expect(episodeGets()).toBe(3));
    expect(onChanged).toHaveBeenCalledTimes(2);
  });
});
