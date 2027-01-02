import React, { useId } from 'react';
import { Box, FormControl, InputLabel, MenuItem, Select, Typography } from '../../../ui';
import { InfoTooltip } from '../../../shared/InfoTooltip';
import RemoteThumbnail, { REMOTE_THUMB_HEIGHT, REMOTE_THUMB_WIDTH } from '../../../shared/RemoteThumbnail';
import VideoThumbnail from '../../../shared/VideoThumbnail';
import { PosterSource, PreviewEpisode, ShowPoster, TitleShowPreview } from '../../../../types/titleShows';
import { youtubeThumbnailUrl } from '../../../../utils/youtubeUrls';
import { firstKnownEpisode } from './firstKnownEpisode';

const HEADING = 'Poster';
const INFO = 'The picture your media server shows for this show. Youtarr builds it from an episode\'s thumbnail, which it gets '
  + 'from YouTube when that episode is not downloaded. A poster.jpg you put in the show\'s folder yourself is never replaced. '
  + 'Your media server may keep the old poster until you refresh the show there.';
const SOURCES: Array<{ value: PosterSource; label: string }> = [
  { value: 'first', label: 'The first episode\'s thumbnail' },
  { value: 'episode', label: 'An episode\'s thumbnail' },
  { value: 'channel', label: 'The channel\'s picture' },
];
const CHOOSE_EPISODE = 'Choose an episode';
const NO_EPISODE = 'No episode yet.';
const THUMB_ICON_SIZE = 16;

const episodeLabel = (episode: PreviewEpisode): string => (episode.code ? `${episode.code} - ${episode.title}` : episode.title);

interface PosterTarget {
  youtubeId: string;
  title: string;
  /** Only a download has the cached thumbnail; anything else is shown from YouTube */
  downloaded: boolean;
}

const episodeTarget = (episode: PreviewEpisode): PosterTarget => ({
  youtubeId: episode.youtubeId, title: episode.title, downloaded: episode.downloadState === 'downloaded',
});

/**
 * A stored choice the show's list does not hold (past the cut list, or it left the show), as the rest of the
 * preview knows it; else by its id, not downloaded as far as the page knows.
 */
function outsideTarget(preview: TitleShowPreview | null, youtubeId: string): PosterTarget {
  const known = preview ? [
    ...preview.shows.flatMap((show) => show.episodes.map(episodeTarget)),
    ...preview.unmatched.videos,
    ...preview.duplicates,
    ...preview.changes,
  ].find((video) => video.youtubeId === youtubeId && video.title) : undefined;
  if (known?.title) return { youtubeId, title: known.title, downloaded: known.downloaded };
  const unsupported = preview?.unsupported.find((video) => video.youtubeId === youtubeId && video.title);
  return { youtubeId, title: unsupported?.title ?? youtubeId, downloaded: false };
}

/** The thumbnail the choice points at: the first known episode (server order), the chosen one, or none. */
function posterTarget(
  source: PosterSource, episodes: PreviewEpisode[] | null, chosen: PreviewEpisode | null, outside: PosterTarget | null
): PosterTarget | null {
  if (source === 'first') {
    const first = episodes ? firstKnownEpisode(episodes) : null;
    return first ? episodeTarget(first) : null;
  }
  if (source !== 'episode') return null;
  return chosen ? episodeTarget(chosen) : outside;
}

interface TitleShowPosterPickerProps {
  poster: ShowPoster;
  onChange: (poster: ShowPoster) => void;
  /** The editor's live preview, null until one arrives */
  preview: TitleShowPreview | null;
  /** This show's key in the preview */
  showKey: string;
}

/** Where the show's poster comes from, with the episode to take it from and a small look at its thumbnail. */
function TitleShowPosterPicker({ poster, onChange, preview, showKey }: TitleShowPosterPickerProps) {
  const sourceLabelId = useId();
  const episodeLabelId = useId();
  const episodes = preview ? preview.shows.find((show) => show.key === showKey)?.episodes ?? [] : null;
  const chosen = poster.youtubeId ? episodes?.find((episode) => episode.youtubeId === poster.youtubeId) ?? null : null;
  // A stored choice the list does not hold still shows as chosen.
  const outside = poster.youtubeId && !chosen ? outsideTarget(preview, poster.youtubeId) : null;

  const target = posterTarget(poster.source, episodes, chosen, outside);
  const noEpisodes = episodes !== null && episodes.length === 0;

  return (
    <Box className="flex flex-col gap-2">
      <Box className="flex items-center">
        <Typography variant="body2" className="font-semibold">{HEADING}</Typography>
        <InfoTooltip text={INFO} label={`About ${HEADING}`} />
      </Box>
      <Box className="flex flex-wrap items-start gap-3">
        <FormControl className="min-w-[220px]">
          <InputLabel id={sourceLabelId} shrink>Poster from</InputLabel>
          <Select
            labelId={sourceLabelId}
            size="small"
            value={poster.source}
            onChange={(event) => onChange({ ...poster, source: event.target.value as PosterSource })}
          >
            {SOURCES.map((source) => <MenuItem key={source.value} value={source.value}>{source.label}</MenuItem>)}
          </Select>
        </FormControl>
        {poster.source === 'episode' && (
          <Box className="flex min-w-[220px] max-w-full flex-1 flex-col gap-1">
            <FormControl className="w-full">
              <InputLabel id={episodeLabelId} shrink>Episode</InputLabel>
              <Select
                labelId={episodeLabelId}
                size="small"
                fullWidth
                className="min-w-0 [&>span]:truncate"
                disabled={episodes === null || noEpisodes}
                value={poster.youtubeId ?? ''}
                onChange={(event) => onChange({ ...poster, youtubeId: event.target.value || null })}
              >
                {!poster.youtubeId && <MenuItem value="">{CHOOSE_EPISODE}</MenuItem>}
                {outside && <MenuItem value={outside.youtubeId}>{outside.title}</MenuItem>}
                {(episodes ?? []).map((episode) => (
                  <MenuItem key={episode.youtubeId} value={episode.youtubeId}>{episodeLabel(episode)}</MenuItem>
                ))}
              </Select>
            </FormControl>
            {noEpisodes && <Typography variant="caption" color="text.secondary">{NO_EPISODE}</Typography>}
          </Box>
        )}
        {target?.downloaded && (
          <VideoThumbnail
            video={{ youtubeId: target.youtubeId, youTubeVideoName: `Thumbnail of ${target.title}` }}
            width={REMOTE_THUMB_WIDTH}
            height={REMOTE_THUMB_HEIGHT}
            iconSize={THUMB_ICON_SIZE}
          />
        )}
        {target && !target.downloaded && (
          <RemoteThumbnail src={youtubeThumbnailUrl(target.youtubeId)} alt={`Thumbnail of ${target.title}`} className="shrink-0" />
        )}
      </Box>
    </Box>
  );
}

export default TitleShowPosterPicker;
