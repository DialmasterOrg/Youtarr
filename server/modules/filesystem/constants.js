/**
 * Shared constants for file and path operations
 * Single source of truth for all path-related constants
 */

/**
 * Prefix added to subfolder names for namespace safety
 * Subfolders are stored without this prefix in the database
 * but always have it when on the filesystem
 */
const SUBFOLDER_PREFIX = '__';

/**
 * Sentinel value for explicitly specifying "use global default subfolder"
 * This distinguishes from NULL which means "download to root" (backwards compatible)
 */
const GLOBAL_DEFAULT_SENTINEL = '##USE_GLOBAL_DEFAULT##';

/**
 * Sentinel value for explicitly specifying "download to root directory"
 * Used in manual downloads to override channel subfolder settings and download directly to root
 */
const ROOT_SENTINEL = '##ROOT##';

/**
 * Default video file extensions in priority order
 * Used when searching for video files with unknown extensions
 */
const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mkv', '.m4v', '.avi'];

/**
 * Audio file extensions for MP3 downloads
 */
const AUDIO_EXTENSIONS = ['.mp3'];

/**
 * All media file extensions (video + audio)
 * Used when searching for any downloaded media
 */
const MEDIA_EXTENSIONS = [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS];

/**
 * yt-dlp output template for channel folder name
 * Uses uploader with fallback to channel, then uploader_id
 * Truncated to 80 bytes max to avoid filesystem path length issues with UTF-8 characters
 */
const CHANNEL_TEMPLATE = '%(uploader,channel,uploader_id).80B';

/**
 * Default prefix for the user-customizable video filename template.
 * Composed with VIDEO_FILENAME_SUFFIX to produce the full yt-dlp -o template.
 * The title is capped at 64 bytes: the prefix appears twice in the full path
 * (per-video folder + filename), and Plex on Windows silently skips any file
 * whose full path reaches 260 chars. Installs that saved the setting keep
 * their persisted prefix; this default only applies until they touch it.
 */
const DEFAULT_VIDEO_FILENAME_PREFIX = `${CHANNEL_TEMPLATE} - %(title).64B`;

/**
 * Locked suffix appended to every user-customized video filename.
 * Required for Youtarr's file-to-DB matching (see YOUTUBE_ID_BRACKET_PATTERN).
 */
const VIDEO_FILENAME_SUFFIX = '[%(id)s].%(ext)s';

/**
 * Normalize a user-supplied filename prefix: fall back to the default when
 * null/undefined, then strip trailing whitespace. Shared by the three
 * filename composers below.
 */
function normalizePrefix(prefix) {
  const effective = prefix == null ? DEFAULT_VIDEO_FILENAME_PREFIX : prefix;
  return effective.replace(/\s+$/, '');
}

/**
 * Compose the full yt-dlp video file template from a user-supplied prefix.
 * Inserts a single space between non-empty prefix and suffix; emits suffix
 * alone when the prefix is empty/whitespace as defensive fallback behavior.
 * User-facing config validation rejects empty prefixes. Null/undefined falls
 * back to the default prefix so callers without config still produce a valid template.
 */
function composeVideoFileTemplate(prefix) {
  const trimmed = normalizePrefix(prefix);
  return trimmed.length === 0
    ? VIDEO_FILENAME_SUFFIX
    : `${trimmed} ${VIDEO_FILENAME_SUFFIX}`;
}

/**
 * Compose the thumbnail filename template (no extension; yt-dlp adds .jpg via
 * --convert-thumbnails). Mirrors the video file template so the post-processor
 * can pair thumbnail + video by stem.
 */
function composeThumbnailFilename(prefix) {
  const trimmed = normalizePrefix(prefix);
  return trimmed.length === 0 ? '[%(id)s]' : `${trimmed} [%(id)s]`;
}

/**
 * Compose the per-video directory name from a user-supplied prefix.
 * Non-empty prefixes get " - %(id)s"; empty prefixes use "%(id)s" alone.
 * User-facing config validation rejects empty prefixes, so the empty form is
 * defensive fallback behavior for older/hand-edited configs.
 * The non-empty form matches YOUTUBE_ID_DASH_PATTERN for directory ID extraction.
 * Same composition rules as composeVideoFileTemplate.
 */
function composeVideoFolderName(prefix) {
  const trimmed = normalizePrefix(prefix);
  return trimmed.length === 0 ? '%(id)s' : `${trimmed} - %(id)s`;
}

/**
 * Pattern to extract YouTube video ID from filename
 * Matches the file's own trailing [VideoID] (10-12 alphanumeric characters,
 * including - and _), followed only by its extension or sidecar suffix
 * (".mp4", ".f137.mp4", ".en.vtt"). Anchored to the last token so a title
 * that mentions another video's ID ("Reference [ID] [otherId].mp4") yields
 * otherId.
 */
const YOUTUBE_ID_BRACKET_PATTERN = /\[([a-zA-Z0-9_-]{10,12})\][^\s[\]]*$/;

/**
 * Pattern to extract YouTube video ID from directory name
 * Matches " - VideoID" at the end of directory name
 */
const YOUTUBE_ID_DASH_PATTERN = / - ([a-zA-Z0-9_-]{10,12})$/;

/**
 * Pattern to validate a YouTube video ID string
 */
const YOUTUBE_ID_PATTERN = /^[a-zA-Z0-9_-]{10,12}$/;

/**
 * Pattern to identify main video files (not fragments)
 * Matches [VideoID].mp4/mkv/webm but NOT .fXXX.mp4
 */
const MAIN_VIDEO_FILE_PATTERN = /\[[a-zA-Z0-9_-]{10,12}\]\.(mp4|mkv|webm)$/;

/**
 * Pattern to identify video fragment files (to exclude)
 */
const FRAGMENT_FILE_PATTERN = /\.f[\d-]+\.(mp4|m4a|webm|mkv)$/;

/**
 * Files that can be ignored when deciding whether a channel directory is empty
 * If a channel directory contains ONLY these files (and no actual video content),
 * it is considered "effectively empty" and eligible for cleanup
 */
const CHANNEL_CLEANUP_IGNORABLE_FILES = [
  'poster.jpg',
  'poster.png',
  'poster.jpeg',
  'backdrop.jpg',
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
];

/**
 * Channel .m3u playlist files (e.g., "Channel Name.m3u") are derived,
 * regenerable metadata. Their presence must not keep an otherwise-empty
 * channel directory alive after its videos are deleted. Also matches a
 * ".m3u.tmp" staging file stranded by a crash mid-write.
 */
const M3U_FILE_PATTERN = /\.m3u(\.tmp)?$/i;

/**
 * AppleDouble metadata files written by macOS SMB clients (e.g., "._video.mp4").
 * These are sidecar metadata for an underlying file; once the underlying file
 * is gone, the sidecar is orphaned junk and safe to remove. Mac SMB also tends
 * to write these into a directory in response to other operations, which can
 * race with rmdir and cause spurious ENOTEMPTY (issue #370).
 */
const APPLEDOUBLE_FILE_PATTERN = /^\._/;

/**
 * Library folder name of the downloads folder itself; subfolders are named
 * without their __ prefix.
 */
const MAIN_LIBRARY_FOLDER = '';

/**
 * Season folder inside a TV show folder: "Season 00", "Season 01", "Season 2024".
 */
const SEASON_FOLDER_PATTERN = /^Season (\d+)$/;

/**
 * Season-level metadata and art that cannot keep an emptied season folder
 * alive in a TV library folder: season.nfo plus the season poster names Plex,
 * Jellyfin, Emby and Kodi read. Episode files and their sidecars carry the
 * video's [id] and are deleted with it.
 */
const TV_SEASON_IGNORABLE_FILE_PATTERN = /^(season\.nfo|(poster|folder|banner|fanart|backdrop|landscape|thumb)\.(jpe?g|png|webp|tbn)|season(\d+|-specials)(-(poster|banner|fanart|landscape))?\.(jpe?g|png|webp|tbn))$/i;

/**
 * Show-level metadata and art that cannot keep a TV show folder alive once its
 * season folders are gone: tvshow.nfo, show art, season posters stored at the
 * show level, and .plexignore. Only applied inside TV library folders.
 */
const TV_SHOW_IGNORABLE_FILE_PATTERN = /^(tvshow\.nfo|\.plexignore|\.poster\.youtarr-part-\d+-[0-9a-f]+\.jpg|(poster|folder|banner|fanart|backdrop|landscape|logo|clearlogo|clearart|thumb)\.(jpe?g|png|webp|tbn)|season(\d+|-specials|-all)(-(poster|banner|fanart|landscape))?\.(jpe?g|png|webp|tbn))$/i;

/**
 * The temp file a show poster is written to before its rename over
 * poster.jpg (tvShows/showPoster): `.poster.youtarr-part-<pid>-<random hex>.jpg`.
 * One a crash left behind is junk to the cleanups above.
 */
const SHOW_POSTER_TEMP_PREFIX = '.poster.youtarr-part-';
const SHOW_POSTER_TEMP_FILE_PATTERN = /^\.poster\.youtarr-part-\d+-[0-9a-f]+\.jpg$/;

/**
 * Entries Youtarr itself creates at the top of the downloads folder: the
 * local temp folder, the playlist m3u folder, and the write test the download
 * preflight leaves behind if it is interrupted. Youtarr may create them on a
 * bare mount point while a share is down, so the library check ignores them
 * when deciding whether the folder looks mounted.
 */
const LOCAL_TEMP_DIR_NAME = '.youtarr_tmp';
const M3U_FOLDER_NAME = '__playlists__';
const HEALTHCHECK_FILE_PREFIX = '.youtarr_healthcheck_';
// Temporary hardlinks handed to Sonarr and Radarr (modules/arrBridge). Never
// library content: every walk of the downloads folder skips it.
const ARR_STAGING_DIR_NAME = '.arr-staging';
// Suffix of the staging copy a move of downloads makes across filesystems
// (fileOperations.moveFileNoClobber, reorganize/relocate). Not library
// content: the rescan walk skips folders ending in it.
const NO_CLOBBER_STAGING_SUFFIX = '.reorganize.part';

module.exports = {
  SUBFOLDER_PREFIX,
  LOCAL_TEMP_DIR_NAME,
  ARR_STAGING_DIR_NAME,
  NO_CLOBBER_STAGING_SUFFIX,
  M3U_FOLDER_NAME,
  HEALTHCHECK_FILE_PREFIX,
  GLOBAL_DEFAULT_SENTINEL,
  ROOT_SENTINEL,
  VIDEO_EXTENSIONS,
  AUDIO_EXTENSIONS,
  MEDIA_EXTENSIONS,
  CHANNEL_TEMPLATE,
  DEFAULT_VIDEO_FILENAME_PREFIX,
  VIDEO_FILENAME_SUFFIX,
  composeVideoFileTemplate,
  composeThumbnailFilename,
  composeVideoFolderName,
  YOUTUBE_ID_BRACKET_PATTERN,
  YOUTUBE_ID_DASH_PATTERN,
  YOUTUBE_ID_PATTERN,
  MAIN_VIDEO_FILE_PATTERN,
  FRAGMENT_FILE_PATTERN,
  CHANNEL_CLEANUP_IGNORABLE_FILES,
  M3U_FILE_PATTERN,
  APPLEDOUBLE_FILE_PATTERN,
  MAIN_LIBRARY_FOLDER,
  SEASON_FOLDER_PATTERN,
  TV_SEASON_IGNORABLE_FILE_PATTERN,
  TV_SHOW_IGNORABLE_FILE_PATTERN,
  SHOW_POSTER_TEMP_PREFIX,
  SHOW_POSTER_TEMP_FILE_PATTERN
};
