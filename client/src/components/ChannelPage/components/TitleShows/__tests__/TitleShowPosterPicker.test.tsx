import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { PreviewEpisode, ShowPoster, TitleShowPreview } from '../../../../../types/titleShows';
import TitleShowPosterPicker from '../TitleShowPosterPicker';

const POSTER_INFO = 'The picture your media server shows for this show. Youtarr builds it from an episode\'s thumbnail, which it '
  + 'gets from YouTube when that episode is not downloaded. A poster.jpg you put in the show\'s folder yourself is never replaced. '
  + 'Your media server may keep the old poster until you refresh the show there.';

function episode(youtubeId: string, extra: Partial<PreviewEpisode> = {}): PreviewEpisode {
  return {
    youtubeId, title: `Final Life: Episode ${youtubeId}`, season: 1, episode: 1, code: 'S01E01', status: 'assigned',
    episodeTitle: null, patternIndex: 0, downloadState: 'downloaded', ...extra,
  };
}

const NOT_DOWNLOADED = episode('e1', { title: 'Final Life: Episode 1 - Start', code: 'S01E01', downloadState: 'not_downloaded' });
const DOWNLOADED = episode('e2', { title: 'Final Life: Episode 2 - Night', code: 'S01E02', episode: 2 });
const WAITING = episode('e3', {
  title: 'Final Life: Year One', code: null, season: null, episode: null, status: 'pending_number', downloadState: 'not_downloaded',
});

const SEASON_ZERO = episode('e0', { title: 'Final Life: Special', season: 0, episode: 1, code: 'S00E01' });

function previewWith(episodes: PreviewEpisode[], unmatched: Array<{ youtubeId: string; title: string }> = []): TitleShowPreview {
  return {
    knownVideos: episodes.length,
    shows: [{
      key: 'title:3', id: 3, name: 'Final Life', folderName: 'Final Life',
      counts: { episodes: episodes.length, downloaded: 0, pending: 0, duplicates: 0, unsupported: 0 }, episodes, truncated: false,
    }],
    duplicates: [], gaps: [], unsupported: [],
    unmatched: { count: unmatched.length, videos: unmatched.map((video) => ({ ...video, downloaded: true })) },
    changes: [], changeCount: 0, staysOutside: 0, filesToMove: 0, compiled: [],
  };
}

const FULL = previewWith([NOT_DOWNLOADED, DOWNLOADED, WAITING]);

function renderPicker(poster: ShowPoster, preview: TitleShowPreview | null = FULL) {
  const onChange = jest.fn();
  render(<TitleShowPosterPicker poster={poster} onChange={onChange} preview={preview} showKey="title:3" />);
  return { onChange };
}

const sourceSelect = () => screen.getByRole('button', { name: 'Poster from' });
const episodeSelect = () => screen.getByRole('button', { name: 'Episode' });

describe('TitleShowPosterPicker', () => {
  test('explains the poster behind an info icon', async () => {
    const user = userEvent.setup();
    renderPicker({ source: 'first', youtubeId: null });
    expect(screen.getByText('Poster')).toBeInTheDocument();
    await user.hover(screen.getByRole('button', { name: 'About Poster' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(POSTER_INFO);
  });

  test('offers the three places a poster comes from', async () => {
    renderPicker({ source: 'first', youtubeId: null });
    expect(sourceSelect()).toHaveTextContent('The first episode\'s thumbnail');
    fireEvent.mouseDown(sourceSelect());
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'The first episode\'s thumbnail', 'An episode\'s thumbnail', 'The channel\'s picture',
    ]);
  });

  test('keeps the chosen episode when another source is picked', async () => {
    const { onChange } = renderPicker({ source: 'episode', youtubeId: 'e2' });
    fireEvent.mouseDown(sourceSelect());
    await userEvent.click(await screen.findByRole('option', { name: 'The channel\'s picture' }));
    expect(onChange).toHaveBeenCalledWith({ source: 'channel', youtubeId: 'e2' });
  });

  test('asks for no episode with the first episode\'s thumbnail or the channel\'s picture', () => {
    renderPicker({ source: 'channel', youtubeId: null });
    expect(screen.queryByRole('button', { name: 'Episode' })).not.toBeInTheDocument();
  });

  describe('An episode\'s thumbnail', () => {
    test('lists the show\'s episodes by code and title, a waiting one by its title alone', async () => {
      renderPicker({ source: 'episode', youtubeId: null });
      fireEvent.mouseDown(episodeSelect());
      expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
        'Choose an episode',
        'S01E01 - Final Life: Episode 1 - Start',
        'S01E02 - Final Life: Episode 2 - Night',
        'Final Life: Year One',
      ]);
    });

    test('asks for an episode while none is chosen', () => {
      renderPicker({ source: 'episode', youtubeId: null });
      expect(episodeSelect()).toHaveTextContent('Choose an episode');
    });

    test('takes the episode picked', async () => {
      const { onChange } = renderPicker({ source: 'episode', youtubeId: null });
      fireEvent.mouseDown(episodeSelect());
      await userEvent.click(await screen.findByRole('option', { name: 'S01E02 - Final Life: Episode 2 - Night' }));
      expect(onChange).toHaveBeenCalledWith({ source: 'episode', youtubeId: 'e2' });
    });

    test('takes a chosen episode that is not downloaded as it is, with no waiting line', () => {
      renderPicker({ source: 'episode', youtubeId: 'e1' });
      expect(episodeSelect()).toHaveTextContent('S01E01 - Final Life: Episode 1 - Start');
      expect(screen.queryByText(/downloaded/)).not.toBeInTheDocument();
    });

    test('says the show has no episode yet, and offers none', () => {
      renderPicker({ source: 'episode', youtubeId: null }, previewWith([]));
      expect(screen.getByText('No episode yet.')).toBeInTheDocument();
      expect(episodeSelect()).toBeDisabled();
    });

    test('waits for the preview before listing episodes, without saying there are none', () => {
      renderPicker({ source: 'episode', youtubeId: null }, null);
      expect(episodeSelect()).toBeDisabled();
      expect(screen.queryByText('No episode yet.')).not.toBeInTheDocument();
    });

    test('still shows a stored episode the list does not hold, by its title from the page', () => {
      renderPicker({ source: 'episode', youtubeId: 'gone1234567' }, previewWith([DOWNLOADED], [{ youtubeId: 'gone1234567', title: 'Final Life: Bloopers' }]));
      expect(episodeSelect()).toHaveTextContent('Final Life: Bloopers');
    });

    test('still shows a stored episode whose title the page does not have, by its id', () => {
      renderPicker({ source: 'episode', youtubeId: 'gone1234567' }, previewWith([DOWNLOADED]));
      expect(episodeSelect()).toHaveTextContent('gone1234567');
    });
  });

  describe('the thumbnail it points at', () => {
    test('is the first known episode\'s for the first episode\'s thumbnail, from YouTube while it is not downloaded', () => {
      renderPicker({ source: 'first', youtubeId: null }, previewWith([WAITING, DOWNLOADED, NOT_DOWNLOADED]));
      expect(screen.getByRole('img', { name: 'Thumbnail of Final Life: Episode 1 - Start' }))
        .toHaveAttribute('src', 'https://i.ytimg.com/vi/e1/mqdefault.jpg');
    });

    test('is the first known episode\'s own copy once it is downloaded', () => {
      renderPicker({ source: 'first', youtubeId: null }, previewWith([SEASON_ZERO, DOWNLOADED]));
      expect(screen.getByRole('img', { name: 'Thumbnail of Final Life: Episode 2 - Night' }))
        .toHaveAttribute('src', '/images/videothumb-e2.jpg');
    });

    test('is none for the first episode\'s thumbnail while the show has no episode', () => {
      renderPicker({ source: 'first', youtubeId: null }, previewWith([]));
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
    });

    test('is the chosen episode\'s own copy once it is downloaded', () => {
      renderPicker({ source: 'episode', youtubeId: 'e2' });
      expect(screen.getByRole('img', { name: 'Thumbnail of Final Life: Episode 2 - Night' }))
        .toHaveAttribute('src', '/images/videothumb-e2.jpg');
    });

    test('is the chosen episode\'s from YouTube while it is not downloaded', () => {
      renderPicker({ source: 'episode', youtubeId: 'e1' });
      expect(screen.getByRole('img', { name: 'Thumbnail of Final Life: Episode 1 - Start' }))
        .toHaveAttribute('src', 'https://i.ytimg.com/vi/e1/mqdefault.jpg');
    });

    test('is the stored episode\'s own copy when the list does not hold it and the page knows it is downloaded', () => {
      renderPicker({ source: 'episode', youtubeId: 'gone1234567' }, previewWith([DOWNLOADED], [{ youtubeId: 'gone1234567', title: 'Final Life: Bloopers' }]));
      expect(screen.getByRole('img', { name: 'Thumbnail of Final Life: Bloopers' })).toHaveAttribute('src', '/images/videothumb-gone1234567.jpg');
    });

    test('is the stored episode\'s from YouTube when the page knows nothing of it', () => {
      renderPicker({ source: 'episode', youtubeId: 'gone1234567' }, previewWith([DOWNLOADED]));
      expect(screen.getByRole('img', { name: 'Thumbnail of gone1234567' }))
        .toHaveAttribute('src', 'https://i.ytimg.com/vi/gone1234567/mqdefault.jpg');
    });

    test('is none for the channel\'s picture', () => {
      renderPicker({ source: 'channel', youtubeId: null });
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
    });
  });
});
