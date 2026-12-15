import type { EpisodeInfo, LibraryFolderExample, LibraryLayout } from '../../types/tvShows';

/** The type section's example tree and reads-as line (UI 5.7.3), drawn from the folder's latest download. */

const LAST = '`-- ';
const BRANCH = '|-- ';
const INDENT = '    ';

export interface PreviewExample {
  channelName: string;
  title: string;
  youtubeId: string;
  relativePath: string;
  episode: EpisodeInfo | null;
  /** A real download (false: the sample) */
  real: boolean;
}

export const SAMPLE_EXAMPLE: PreviewExample = {
  channelName: 'Channel Name', title: 'Video Title', youtubeId: 'aBcD3fGh1jK', relativePath: '',
  episode: { showName: 'Channel Name', season: 2026, episode: 9281530, code: 'S2026E09281530' }, real: false,
};

export function exampleFrom(example: LibraryFolderExample | null): PreviewExample {
  if (!example) return SAMPLE_EXAMPLE;
  return {
    channelName: example.channelName || SAMPLE_EXAMPLE.channelName,
    title: example.title || SAMPLE_EXAMPLE.title,
    youtubeId: example.youtubeId,
    relativePath: example.relativePath,
    episode: example.episode,
    real: true,
  };
}

export interface PreviewRow {
  prefix: string;
  name: string;
  note?: string;
  kind: 'dir' | 'media' | 'file';
}

// The example's real path, when it has the shape of the type (a folder can
// hold flat and per-video downloads side by side).
function realSegments(example: PreviewExample, layout: LibraryLayout): string[] | null {
  if (!example.real || !example.relativePath) return null;
  const segments = example.relativePath.split('/').filter(Boolean);
  if (layout === 'tv') return segments.length === 3 ? segments : null;
  return segments.length === 2 || segments.length === 3 ? segments : null;
}

/** A year season and an MMDDHHMM episode: the date numbering's shape. */
const DATE_NUMBERED = /^S\d{4}E\d{8}\b/;

function computedEpisode(example: PreviewExample): string[] {
  const episode = example.episode ?? (SAMPLE_EXAMPLE.episode as EpisodeInfo);
  return [
    episode.showName || example.channelName, `Season ${episode.season}`,
    `${episode.code} - ${example.title} [${example.youtubeId}].mp4`,
  ];
}

export function previewRows({ folderName, baseName, layout, example, flat = false }: {
  folderName: string; baseName: string; layout: LibraryLayout; example: PreviewExample; flat?: boolean;
}): PreviewRow[] {
  const rows: PreviewRow[] = [];
  const root = folderName ? `__${folderName}/` : `${baseName}/`;
  rows.push({ prefix: '', name: root, note: folderName ? 'library folder' : 'downloads folder', kind: 'dir' });
  const real = realSegments(example, layout);
  if (layout === 'tv') {
    const [show, seasonDir, file] = real ?? computedEpisode(example);
    rows.push({ prefix: LAST, name: `${show}/`, note: 'the show', kind: 'dir' });
    rows.push({ prefix: `${INDENT}${BRANCH}`, name: 'tvshow.nfo, poster.jpg', kind: 'file' });
    rows.push({ prefix: `${INDENT}${LAST}`, name: `${seasonDir}/`, note: DATE_NUMBERED.test(file) ? 'upload year' : 'the season', kind: 'dir' });
    rows.push({
      prefix: `${INDENT}${INDENT}${LAST}`, name: file,
      note: real ? 'the episode, plus an .nfo' : 'episode number = upload time, plus an .nfo', kind: 'media',
    });
    return rows;
  }
  const computed = flat
    ? [example.channelName, `${example.channelName} - ${example.title} [${example.youtubeId}].mp4`]
    : [example.channelName, `${example.channelName} - ${example.title} - ${example.youtubeId}`,
      `${example.channelName} - ${example.title} [${example.youtubeId}].mp4`];
  const segments = real ?? computed;
  const channel = segments[0];
  const file = segments[segments.length - 1];
  const videoFolder = segments.length === 3 ? segments[1] : null;
  rows.push({ prefix: LAST, name: `${channel}/`, note: 'the channel', kind: 'dir' });
  if (videoFolder) {
    rows.push({ prefix: `${INDENT}${BRANCH}`, name: 'poster.jpg', kind: 'file' });
    rows.push({ prefix: `${INDENT}${LAST}`, name: `${videoFolder}/`, note: 'one folder per video', kind: 'dir' });
    rows.push({ prefix: `${INDENT}${INDENT}${LAST}`, name: file, note: 'the movie, plus an .nfo', kind: 'media' });
  } else {
    rows.push({ prefix: `${INDENT}${BRANCH}`, name: 'poster.jpg', kind: 'file' });
    rows.push({ prefix: `${INDENT}${LAST}`, name: file, note: 'the movie, plus an .nfo', kind: 'media' });
  }
  return rows;
}

export function readsAs(layout: LibraryLayout, example: PreviewExample): string {
  if (layout === 'videos') return `Shows up as one movie per video, titled "${example.title}".`;
  const { episode } = example;
  const show = episode?.showName || realSegments(example, 'tv')?.[0] || example.channelName;
  if (!episode) return `Shows up as the show ${show}.`;
  return `Shows up as the show ${show}, Season ${episode.season}, episode ${episode.episode}.`;
}
