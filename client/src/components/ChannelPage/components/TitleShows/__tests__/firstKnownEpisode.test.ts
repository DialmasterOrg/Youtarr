import { PreviewEpisode } from '../../../../../types/titleShows';
import { firstKnownEpisode } from '../firstKnownEpisode';

function episode(youtubeId: string, season: number | null, number: number | null): PreviewEpisode {
  return {
    youtubeId, title: youtubeId, season, episode: number, code: null, downloadState: 'not_downloaded',
    status: season === null || number === null ? 'pending_number' : 'assigned', episodeTitle: null, patternIndex: 0,
  };
}

const firstId = (episodes: PreviewEpisode[]) => firstKnownEpisode(episodes)?.youtubeId ?? null;

describe('firstKnownEpisode', () => {
  test('is none for a show without episodes', () => {
    expect(firstKnownEpisode([])).toBeNull();
  });

  test('takes the lowest season, then the lowest episode', () => {
    expect(firstId([episode('s2e1', 2, 1), episode('s1e5', 1, 5), episode('s1e2', 1, 2)])).toBe('s1e2');
  });

  test('takes a season of 1 or higher before season 0', () => {
    expect(firstId([episode('s0e1', 0, 1), episode('s3e9', 3, 9)])).toBe('s3e9');
  });

  test('takes season 0 when the show has no other season', () => {
    expect(firstId([episode('s0e4', 0, 4), episode('s0e2', 0, 2)])).toBe('s0e2');
  });

  test('takes an episode waiting for its number last', () => {
    expect(firstId([episode('waiting', null, null), episode('s0e1', 0, 1)])).toBe('s0e1');
  });

  test('takes an episode waiting for its number when no episode is numbered', () => {
    expect(firstId([episode('waiting', 2024, null)])).toBe('waiting');
  });

  test('keeps the preview\'s order between equal numbers', () => {
    expect(firstId([episode('second', 1, 1), episode('third', 1, 1)])).toBe('second');
  });

  test('does not reorder the list it is given', () => {
    const episodes = [episode('s2e1', 2, 1), episode('s1e1', 1, 1)];
    firstKnownEpisode(episodes);
    expect(episodes.map((entry) => entry.youtubeId)).toEqual(['s2e1', 's1e1']);
  });
});
