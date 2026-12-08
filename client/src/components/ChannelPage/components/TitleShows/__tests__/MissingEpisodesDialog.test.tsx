import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { MissingEpisodes } from '../../../../../types/titleShows';

const mockHookCalls: Array<Array<string | number | null | undefined>> = [];
let mockState: { data: MissingEpisodes | null; loading: boolean; error: string | null };
jest.mock('../../../hooks/useMissingEpisodes', () => ({
  useMissingEpisodes: (channelId: string | undefined, showId: number | null, token: string | null) => {
    mockHookCalls.push([channelId, showId, token]);
    return mockState;
  },
}));

import MissingEpisodesDialog from '../MissingEpisodesDialog';

const MISSING: MissingEpisodes = {
  showId: 3,
  name: 'Beyblade',
  seasons: [
    {
      season: 1, name: 'Beyblade', episodes: 3, downloaded: 1, gaps: [2], gapsTruncated: false,
      notDownloaded: [{ youtubeId: 'b', title: 'BEYBLADE EN Episode 3: Third', episode: 3, code: 'S01E03' }],
    },
    { season: 2, name: null, episodes: 2, downloaded: 2, gaps: [], gapsTruncated: false, notDownloaded: [] },
  ],
};

describe('MissingEpisodesDialog', () => {
  beforeEach(() => {
    mockHookCalls.length = 0;
    mockState = { data: MISSING, loading: false, error: null };
  });

  const renderDialog = (props: Partial<React.ComponentProps<typeof MissingEpisodesDialog>> = {}) => {
    const onClose = jest.fn();
    render(<MissingEpisodesDialog open token="token" channelId="UC1" showId={3} onClose={onClose} {...props} />);
    return { onClose };
  };

  test('names the show in its title', () => {
    renderDialog();
    expect(screen.getByText('Missing episodes of Beyblade')).toBeInTheDocument();
  });

  test('summarizes each season', () => {
    renderDialog();
    expect(screen.getByText('Season 1, Beyblade: 1 of 3 downloaded')).toBeInTheDocument();
    expect(screen.getByText('Season 2: all 2 downloaded')).toBeInTheDocument();
  });

  test('lists the episodes not downloaded yet', () => {
    renderDialog();
    const list = screen.getByRole('list', { name: 'Season 1 not downloaded' });
    expect(within(list).getByText('S01E03')).toBeInTheDocument();
    expect(within(list).getByText('BEYBLADE EN Episode 3: Third')).toBeInTheDocument();
  });

  test('lists the numbers no known video holds', () => {
    renderDialog();
    expect(screen.getByText('No known video for E2.')).toBeInTheDocument();
  });

  test('explains the numbers no known video holds through an info button reached by keyboard', async () => {
    const user = userEvent.setup();
    renderDialog();
    const info = screen.getByRole('button', { name: 'More information' });
    expect(screen.getByText('No known video for E2.')).not.toHaveAttribute('title');

    await user.tab();

    expect(info).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Numbers between 1 and the highest episode that no known video holds: not uploaded, uploaded under another title, '
        + 'or not listed yet (use Load More on the channel page).'
    );
  });

  test('shows no info button for a season without missing numbers', () => {
    mockState.data = { ...MISSING, seasons: [MISSING.seasons[1]] };
    renderDialog();
    expect(screen.queryByRole('button', { name: 'More information' })).not.toBeInTheDocument();
  });

  test('says when a list of numbers is cut', () => {
    mockState.data = { ...MISSING, seasons: [{ ...MISSING.seasons[0], gaps: [2, 4], gapsTruncated: true }] };
    renderDialog();
    expect(screen.getByText('No known video for E2, E4, ....')).toBeInTheDocument();
  });

  test('says when the show has no numbered episodes', () => {
    mockState.data = { ...MISSING, seasons: [] };
    renderDialog();
    expect(screen.getByText('No numbered episodes yet.')).toBeInTheDocument();
  });

  test('reports a failed load', () => {
    mockState = { data: null, loading: false, error: 'Show not found' };
    renderDialog();
    expect(screen.getByText('Show not found')).toBeInTheDocument();
  });

  test('loads only while open', () => {
    renderDialog({ open: false });
    expect(mockHookCalls.every(([, showId]) => showId === null)).toBe(true);
  });

  test('closes', async () => {
    const { onClose } = renderDialog();
    await userEvent.click(screen.getAllByRole('button', { name: 'Close' }).slice(-1)[0]);
    expect(onClose).toHaveBeenCalled();
  });
});
