import { PreviewEpisode } from '../../../../types/titleShows';

const isNumbered = (episode: PreviewEpisode): boolean => episode.season !== null && episode.episode !== null;

// Seasons 1 and up before season 0 (specials), then the lowest season and episode.
function seasonRank(season: number): number {
  return season === 0 ? Number.MAX_SAFE_INTEGER : season;
}

function compareEpisodes(a: PreviewEpisode, b: PreviewEpisode): number {
  const aNumbered = isNumbered(a);
  const bNumbered = isNumbered(b);
  if (aNumbered !== bNumbered) return aNumbered ? -1 : 1;
  if (!aNumbered) return 0;
  return seasonRank(a.season as number) - seasonRank(b.season as number) || (a.episode as number) - (b.episode as number);
}

/**
 * The episode "The first episode's thumbnail" points at, by the server's order: a numbered episode of season 1 or
 * higher before season 0, lowest season then lowest episode, an episode waiting for its number last. Ties keep the
 * preview's order (the server breaks them by upload time, which the preview does not carry).
 */
export function firstKnownEpisode(episodes: PreviewEpisode[]): PreviewEpisode | null {
  return episodes.reduce<PreviewEpisode | null>((first, episode) => (
    first === null || compareEpisodes(episode, first) < 0 ? episode : first
  ), null);
}
