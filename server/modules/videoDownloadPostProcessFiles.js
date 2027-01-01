const fs = require('fs-extra');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { spawnYtDlpSync } = require('./ytdlpProcess');
const configModule = require('./configModule');
const nfoGenerator = require('./nfoGenerator');
const ratingMapper = require('./ratingMapper');
const { parseAdditionalTags } = require('./additionalTags');
const tempPathManager = require('./download/tempPathManager');
const downloadSettingsResolver = require('./download/downloadSettingsResolver');
const YtdlpCommandBuilder = require('./download/ytdlpCommandBuilder');
const { selectSubtitleFilesToPrune } = require('./download/subtitleSidecarPruner');
const { slimInfoJson } = require('./infoJsonSlimmer');
const { JobVideoDownload, Video } = require('../models');
const videoPersistence = require('./videoPersistence');
const { channelFolderCreationBlock } = require('./libraryRootCheck');
const { VIDEO_PERSISTED_MARKER, DESTINATION_UNAVAILABLE_MARKER } = require('./constants/outputMarkers');
const { CHANNEL_THUMBNAIL_SCALE_FILTER } = require('./constants/channelThumbnail');
const { buildChannelUrl } = require('./constants/youtube');
const logger = require('../logger');
const logLevelSync = require('./logLevelSync');
const { buildChannelPath, isFileForVideo, cleanupEmptyParents, moveWithRetries, ensureDirWithRetries, copySyncWithFallback } = require('./filesystem');
const libraryLayouts = require('./tvShows/libraryLayouts');
const routing = require('./tvShows/routing');
const episodePlacement = require('./tvShows/episodePlacement');
const episodeConflicts = require('./tvShows/episodeConflicts');
const { episodeFileName } = require('./tvShows/episodeNaming');
const { LAYOUT_TV, KIND_TITLE_SHOW } = require('./tvShows/constants');
const { ensureShowPoster } = require('./tvShows/showPoster');
const { walkedChannelIdOf, storedOwnerIds } = require('./videoOwner');

// Match the server's log level, including a level chosen in Settings. Quietly:
// this process starts at LOG_LEVEL for every video, and its output is relayed
// into the server log, so an announced change would repeat per download.
logLevelSync.apply({ announce: false });

const activeJobId = process.env.YOUTARR_JOB_ID;

// Flat mode: skip video subfolder, files go directly in channel folder.
// Describes the INCOMING temp layout written by the yt-dlp output template.
const isFlatMode = process.env.YOUTARR_SKIP_VIDEO_FOLDER === 'true';

// Per-video structure mode (manual downloads): the final flat-vs-subfolder
// decision is made here per video (override -> channel -> global) instead of
// being fixed per job. Incoming temp layout is always nested in this mode.
const perVideoStructure = process.env.YOUTARR_STRUCTURE_PER_VIDEO === 'true';
const skipVideoFolderOverrideEnv = process.env.YOUTARR_SKIP_VIDEO_FOLDER_OVERRIDE;

const videoPath = process.argv[2]; // get the media file path (video or audio)
const parsedPath = path.parse(videoPath);
// Note that MP4 videos contain embedded metadata for Plex
// MP3 audio files have their own embedded metadata from yt-dlp
// We only need the .info.json for Youtarr to use
const jsonPath = path.format({
  dir: parsedPath.dir,
  name: parsedPath.name,
  ext: '.info.json'
});

const videoDirectory = path.dirname(videoPath);
// Poster image uses same filename as video but with .jpg extension
const imagePath = path.join(videoDirectory, parsedPath.name + '.jpg');

// Extract the actual channel folder name that yt-dlp created (already sanitized)
// This is more reliable than using jsonData.uploader which may contain special characters
// that yt-dlp sanitizes differently (e.g., #, :, <, >, etc.)
// In flat mode, videoDirectory IS the channel folder; in nested mode, parent is channel folder
const actualChannelFolderName = isFlatMode
  ? path.basename(videoDirectory)
  : path.basename(path.dirname(videoDirectory));

// yt-dlp reports `timestamp` as Unix seconds. Values outside a plausible upload
// window are treated as missing so an obviously wrong instant is not embedded;
// the date-only upload_date is used instead. Premieres can carry a slightly
// future timestamp, so the upper edge allows a day of slack. A badly skewed
// system clock therefore also falls back to the date-only value.
const MAX_UPLOAD_TIMESTAMP_SKEW_MS = 24 * 60 * 60 * 1000;

// Plex reads the ©day atom. Seconds-precision UTC is the form verified against
// AtomicParsley in issue #832; fractional seconds are dropped rather than
// guessing at what each server's date parser accepts.
function formatUploadInstant(timestamp) {
  if (!Number.isFinite(timestamp) || timestamp < 0) {
    return null;
  }
  const millis = timestamp * 1000;
  if (millis > Date.now() + MAX_UPLOAD_TIMESTAMP_SKEW_MS) {
    return null;
  }
  return new Date(millis).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function shouldWriteChannelPosters() {
  const config = configModule.getConfig() || {};
  return config.writeChannelPosters !== false;
}

function shouldWriteVideoNfoFiles() {
  const config = configModule.getConfig() || {};
  return config.writeVideoNfoFiles !== false;
}

function shouldWriteVideoFanart() {
  const config = configModule.getConfig() || {};
  return config.writeVideoFanart === true;
}

function shouldWriteBackdropImages() {
  const config = configModule.getConfig() || {};
  return config.writeBackdropImages === true;
}

function shouldPrefixChannelNameInTitle() {
  const config = configModule.getConfig() || {};
  return config.prefixChannelNameInTitle !== false;
}

// Embed iTunes-compatible metadata into an MP4 using AtomicParsley.
// AtomicParsley writes directly to the iTunes atom container (moov.udta.meta.ilst)
// which Plex reads for "Other Videos" / Personal Media libraries.
// It modifies the file in-place (--overWrite), so no temp file dance is needed.
// tvEpisode ({ showName, episodeTitle }) tags the file as a TV episode. The
// season and episode atoms are never written: AtomicParsley keeps 16 bits,
// ffprobe reads 8, and Jellyfin's "Replace all metadata" would read them.
function embedVideoMetadata(targetPath, jsonData, tvEpisode = null) {
  try {
    const apArgs = [targetPath];

    // Title: "Channel - Title" unless the channel prefix is turned off; an
    // episode title is never prefixed.
    const channelName = jsonData.uploader || jsonData.channel || jsonData.uploader_id || '';
    if (tvEpisode) {
      apArgs.push('--title', tvEpisode.episodeTitle || jsonData.title || '');
      apArgs.push('--TVShowName', tvEpisode.showName);
      apArgs.push('--TVEpisode', jsonData.id);
    } else if (channelName && jsonData.title) {
      const title = shouldPrefixChannelNameInTitle()
        ? `${channelName} - ${jsonData.title}`
        : jsonData.title;
      apArgs.push('--title', title);
    }

    // Genre from YouTube categories
    if (jsonData.categories && jsonData.categories.length > 0) {
      apArgs.push('--genre', jsonData.categories.join(';'));
    }

    // Channel name metadata
    if (channelName) {
      apArgs.push('--TVNetwork', channelName);
      apArgs.push('--copyright', channelName);  // Plex maps cprt atom → Studio
      apArgs.push('--artist', channelName);
      apArgs.push('--album', channelName);       // Plex maps album → Collection
    }

    // Tags as keywords
    if (jsonData.tags && jsonData.tags.length > 0) {
      apArgs.push('--keyword', jsonData.tags.slice(0, 10).join(';'));
    }

    // Preserve the upload instant in MP4 metadata when available. NFO release
    // dates remain date-only for Jellyfin/Emby compatibility.
    const uploadInstant = formatUploadInstant(jsonData.timestamp);
    if (uploadInstant) {
      apArgs.push('--year', uploadInstant);
    } else if (jsonData.upload_date) {
      const year = jsonData.upload_date.substring(0, 4);
      const month = jsonData.upload_date.substring(4, 6);
      const day = jsonData.upload_date.substring(6, 8);
      const releaseDate = `${year}-${month}-${day}`;
      apArgs.push('--year', `${releaseDate}`);
    }

    // Description for Plex Summary
    if (jsonData.description) {
      apArgs.push('--description', jsonData.description.substring(0, 255));
      apArgs.push('--longdesc', jsonData.description);
    }

    // Media type (stik=9 → Movie, used by Plex for personal media)
    apArgs.push('--stik', tvEpisode ? 'TV Show' : 'Movie');

    // Content rating via iTunEXTC atom — this is what Plex actually reads
    const iTunEXTC = ratingMapper.mapToITunEXTC(jsonData.normalized_rating);
    if (iTunEXTC) {
      apArgs.push('--rDNSatom', iTunEXTC, 'name=iTunEXTC', 'domain=com.apple.iTunes');
    }

    apArgs.push('--overWrite');

    logger.info({ targetPath }, 'Embedding metadata via AtomicParsley for Plex');
    const result = spawnSync(configModule.atomicParsleyPath, apArgs, {
      stdio: 'pipe',
      maxBuffer: 10 * 1024 * 1024
    });

    if (result.error) {
      throw result.error;
    }

    if (result.status !== 0) {
      const stderr = result.stderr ? result.stderr.toString() : 'Unknown error';
      throw new Error(`AtomicParsley exited with status ${result.status}: ${stderr}`);
    }

    logger.info({ targetPath }, 'Successfully embedded metadata via AtomicParsley');
  } catch (err) {
    logger.warn({ err, targetPath }, 'Could not embed metadata via AtomicParsley');
  }
}

// Helper function to download channel thumbnail if needed
async function downloadChannelThumbnailIfMissing(channelId) {
  const channelThumbPath = path.join(
    configModule.getImagePath(),
    `channelthumb-${channelId}.jpg`
  );

  if (!fs.existsSync(channelThumbPath)) {
    try {

      // Build the channel URL from the channel ID
      const channelUrl = buildChannelUrl(channelId);

      // Build yt-dlp command using centralized helper so proxy/sleep/cookies are respected
      const ytdlpArgs = YtdlpCommandBuilder.buildThumbnailDownloadArgs(channelUrl, channelThumbPath);

      const result = spawnYtDlpSync(ytdlpArgs, {
        env: {
          ...process.env,
          TMPDIR: tempPathManager.getTempBasePath()
        },
        encoding: 'utf8'
      });

      if (result.error) {
        throw result.error;
      }

      if (result.status !== 0) {
        throw new Error(result.stderr || `yt-dlp exited with code ${result.status}`);
      }

      // Cap the thumbnail's size
      if (fs.existsSync(channelThumbPath)) {
        // Must end in .jpg: ffmpeg picks the output format from the extension.
        const tempPath = path.join(
          configModule.getImagePath(),
          `channelthumb-${channelId}-small.jpg`
        );
        execFileSync(
          configModule.ffmpegPath,
          ['-loglevel', 'error', '-y', '-i', channelThumbPath, '-vf', CHANNEL_THUMBNAIL_SCALE_FILTER, '-q:v', '2', tempPath],
          { stdio: 'pipe' }
        );
        fs.renameSync(tempPath, channelThumbPath);
      }
    } catch (err) {
      logger.warn({ err }, 'Error downloading channel thumbnail');
    }
  }
}

// Helper function to copy channel thumb as poster.jpg to channel folder
async function copyChannelPosterIfNeeded(channelId, channelFolderPath) {
  if (!shouldWriteChannelPosters()) {
    return;
  }

  try {
    const channelPosterPath = path.join(channelFolderPath, 'poster.jpg');
    // Only copy if poster.jpg doesn't already exist
    if (!fs.existsSync(channelPosterPath)) {
      // First ensure we have the channel thumbnail
      await downloadChannelThumbnailIfMissing(channelId);

      const channelThumbPath = path.join(
        configModule.getImagePath(),
        `channelthumb-${channelId}.jpg`
      );

      if (fs.existsSync(channelThumbPath)) {
        copySyncWithFallback(channelThumbPath, channelPosterPath);
        logger.info({ channelFolderPath }, 'Channel poster.jpg created');
      }
    }
  } catch (err) {
    logger.warn({ err }, 'Error copying channel poster');
  }
}

// A title show's own poster, which counts this download (its videos row is
// saved later). When the show folder has no poster.jpg yet, the channel's
// avatar is fetched first if it isn't cached, since the poster falls back to
// it. A failure never fails the download.
async function writeTitleShowPoster(placement, download) {
  if (!shouldWriteChannelPosters()) {
    return;
  }
  try {
    if (!fs.existsSync(path.join(placement.showDir, 'poster.jpg'))) {
      await downloadChannelThumbnailIfMissing(placement.show.channel_id);
    }
    await ensureShowPoster(placement.show, { showFolderPath: placement.showDir, download });
  } catch (err) {
    logger.warn({ err, id: download.youtubeId, showId: placement.show.id }, '[Post-Process] Error writing the show poster');
  }
}

// Copy-only: the banner cache is populated at channel-add time and by the on-enable sweep.
async function copyChannelBackdropIfNeeded(channelId, channelFolderPath) {
  if (!shouldWriteBackdropImages()) {
    return;
  }

  try {
    const channelBackdropPath = path.join(channelFolderPath, 'backdrop.jpg');
    if (!fs.existsSync(channelBackdropPath)) {
      const channelBannerPath = path.join(
        configModule.getImagePath(),
        `channelbanner-${channelId}.jpg`
      );

      if (fs.existsSync(channelBannerPath)) {
        copySyncWithFallback(channelBannerPath, channelBackdropPath);
        logger.info({ channelFolderPath }, 'Channel backdrop.jpg created');
      }
    }
  } catch (err) {
    logger.warn({ err }, 'Error copying channel backdrop');
  }
}

// Delete the subtitle sidecars that subtitleSidecarPruner marks as extra for
// this video: auto-generated tracks superseded by an uploaded track of the
// same language, or extra machine-translated variants next to the bare one.
async function pruneSubtitleSidecars(videoDirectory, fileNames, youtubeId, jsonData) {
  const config = configModule.getConfig() || {};
  if (!config.subtitlesEnabled) return;

  const subtitles = jsonData && jsonData.subtitles;
  const uploadedCodes = subtitles && typeof subtitles === 'object' ? Object.keys(subtitles) : undefined;
  const toPrune = selectSubtitleFilesToPrune({
    fileNames,
    youtubeId,
    uploadedCodes,
    subtitleLanguage: config.subtitleLanguage,
    ytdlpCustomArgs: config.ytdlpCustomArgs,
  });

  for (const fileName of toPrune) {
    const subtitlePath = path.join(videoDirectory, fileName);
    try {
      await fs.remove(subtitlePath);
      logger.info({ subtitlePath }, '[Post-Process] Removed extra subtitle track for a selected language');
    } catch (err) {
      logger.warn({ err, subtitlePath }, '[Post-Process] Failed to remove extra subtitle track');
    }
  }
}

// Parse the per-video owner-channel map (YOUTARR_OWNER_CHANNEL_MAP, set for
// playlist downloads). Maps youtube_id -> owning channel_id, from the per-video
// attribution captured at playlist sync. An entry wins over the .info.json
// channel_id, which for VEVO/Topic uploads points at the auto-generated upload
// channel instead of the channel the user subscribed to.
function parseOwnerChannelMapEnv() {
  const raw = process.env.YOUTARR_OWNER_CHANNEL_MAP;
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    logger.warn({ err }, 'Post-process: could not parse owner channel map');
    return null;
  }
}

// The channel a video already belongs to (videoOwner): its classification's
// channel, else the owner stored on its row; null for a first download. A
// failed read answers null, so the lookup keeps the answer it had without it.
async function storedOwnerChannelId(youtubeId) {
  try {
    return (await storedOwnerIds([youtubeId])).get(youtubeId) || null;
  } catch (err) {
    logger.warn({ err, youtubeId }, 'Post-process: stored owner channel lookup failed');
    return null;
  }
}

// Find the tracked channel that owns this video when no explicit owner was
// passed (manual URL paste, channel auto-download), or when the explicit
// owner has no channels row. `channelvideos` records
// every channel that listed a video; for a VEVO/Topic upload that includes both
// the untracked auto-channel (the video's own channel_id) and the
// subscribed/artist channel. Prefer the video's own channel_id when tracked,
// then the channel whose tab the job walked (an unlisted VEVO upload on the
// artist's tab), then any tracked associated channel; never an untracked id.
async function resolveTrackedOwnerChannelId(youtubeId, metadataChannelId, walkedChannelId = null) {
  if (!youtubeId || youtubeId === 'default') {
    return null;
  }
  try {
    const ChannelVideo = require('../models/channelvideo');
    const { Channel } = require('../models');

    const rows = await ChannelVideo.findAll({
      where: { youtube_id: youtubeId },
      attributes: ['channel_id'],
    });
    // Video's own channel first, then the walked channel, then the channels that listed it.
    const candidates = [metadataChannelId, walkedChannelId, ...rows.map((r) => r.channel_id)].filter(Boolean);
    const unique = [...new Set(candidates)];
    if (unique.length === 0) {
      return null;
    }

    const tracked = await Channel.findAll({
      where: { channel_id: unique },
      attributes: ['channel_id', 'enabled'],
    });
    const enabledIds = new Set(tracked.filter((c) => c.enabled).map((c) => c.channel_id));
    const trackedIds = new Set(tracked.map((c) => c.channel_id));
    // Prefer an enabled owner: only enabled channels contribute routing
    // settings downstream, so a disabled candidate (e.g. a hidden auto-created
    // playlist source channel) must not shadow a later enabled association.
    // A disabled-only match still returns so metadata backfill keeps working.
    for (const candidate of unique) {
      if (enabledIds.has(candidate)) {
        return candidate;
      }
    }
    // No enabled candidate: a re-download (the Videos page passes the
    // uploader's id) keeps the owner stored for the video, so a VEVO episode
    // stays an episode. Read only here, so the common path pays nothing.
    const storedOwnerId = await storedOwnerChannelId(youtubeId);
    if (storedOwnerId && !unique.includes(storedOwnerId)) {
      const [stored] = await Channel.findAll({
        where: { channel_id: [storedOwnerId] },
        attributes: ['channel_id', 'enabled'],
      });
      if (stored && stored.enabled) {
        return storedOwnerId;
      }
      if (stored) {
        trackedIds.add(storedOwnerId);
        unique.push(storedOwnerId);
      }
    }
    for (const candidate of unique) {
      if (trackedIds.has(candidate)) {
        return candidate;
      }
    }
    return null;
  } catch (err) {
    logger.warn({ err, youtubeId }, 'Post-process: tracked owner channel lookup failed');
    return null;
  }
}

// Clean up yt-dlp intermediate files before moving
// In video_mp3 mode with --extract-audio --keep-video, yt-dlp doesn't always
// clean up these intermediate files as it normally would
// Returns the folder listing read before the cleanup.
async function removeYtdlpIntermediates(videoDirectory) {
  const filesInDir = await fs.readdir(videoDirectory);
  for (const file of filesInDir) {
    // Match yt-dlp fragment patterns: .f###.ext or .f###-###.ext where ext is mp4/m4a/webm/mkv
    if (/\.f[\d-]+\.(mp4|m4a|webm|mkv)$/i.test(file)) {
      const fragmentPath = path.join(videoDirectory, file);
      logger.info({ fragmentPath }, '[Post-Process] Removing yt-dlp fragment file');
      await fs.remove(fragmentPath);
    }
    // Remove original thumbnail files (.webp) - these should have been converted to .jpg
    else if (/\.webp$/i.test(file)) {
      const webpPath = path.join(videoDirectory, file);
      logger.info({ webpPath }, '[Post-Process] Removing original webp thumbnail');
      await fs.remove(webpPath);
    }
    // Remove original subtitle files (.vtt) - these should have been converted to .srt
    else if (/\.vtt$/i.test(file)) {
      const vttPath = path.join(videoDirectory, file);
      logger.info({ vttPath }, '[Post-Process] Removing original vtt subtitle');
      await fs.remove(vttPath);
    }
  }
  return filesInDir;
}

// Main execution wrapped in async IIFE to handle async operations
// The library check failure that stops this channel folder from being created
// (libraryRootCheck), or null. A check that cannot run never blocks the move:
// fail open, like the pause.
async function channelFolderBlock(channelFolder) {
  try {
    return await channelFolderCreationBlock(configModule.directoryPath, channelFolder, Video);
  } catch (err) {
    logger.warn({ err }, '[Post-Process] Could not check the downloads folder before the move; moving anyway');
    return null;
  }
}

// Leave the video unsaved when channelFolderBlock refused its destination,
// tell the parent why, and exit. The caller returns right after this.
async function refuseUnavailableDestination(libraryBlock, id, dest) {
  logger.error(
    {
      reason: libraryBlock.reason,
      storageFolder: libraryBlock.path,
      detail: libraryBlock.message,
      src: videoDirectory,
      dest
    },
    '[Post-Process] The destination folder looks unmounted; not moving this video into it'
  );
  logger.error({ videoDirectory }, '[Post-Process] The video was not saved; the job\'s cleanup removes its temp files');
  // Tell the parent why, and wait for the write: stdout is a pipe here,
  // and exiting would drop a line still queued on it.
  await new Promise((resolve) => {
    process.stdout.write(`${DESTINATION_UNAVAILABLE_MARKER}${id}\n`, resolve);
  });
  process.exit(1);
}

(async () => {
  if (fs.existsSync(jsonPath)) {
    // This process keeps its own layout cache. Left empty, routing answers as
    // it did before TV folders existed; a failed load is retried once below.
    let layoutsLoaded = await libraryLayouts.load();

    // Read the JSON file to get the upload_date. Every later write of
    // jsonData (temp path, then jobs/info) saves the slimmed copy.
    const jsonData = slimInfoJson(JSON.parse(fs.readFileSync(jsonPath, 'utf-8')));

    // Parse the upload_date (format: YYYYMMDD) into a Date object
    let uploadDate = null;
    if (jsonData.upload_date) {
      try {
        const dateStr = jsonData.upload_date.toString();
        const year = dateStr.substring(0, 4);
        const month = dateStr.substring(4, 6);
        const day = dateStr.substring(6, 8);
        uploadDate = new Date(`${year}-${month}-${day}T00:00:00`);

        // Check if the date is valid
        if (isNaN(uploadDate.getTime())) {
          logger.warn({ uploadDate: jsonData.upload_date }, 'Invalid upload_date format');
          uploadDate = null;
        }
      } catch (err) {
        logger.warn({ err, uploadDate: jsonData.upload_date }, 'Error parsing upload_date');
        uploadDate = null;
      }
    }

    const filename = path.basename(jsonPath, '.info.json'); // get the filename
    // A token never spans a "[", so an unclosed one left in the title is not
    // read as the start of the ID.
    const matches = filename.match(/\[([^[\]]*)\]/g); // Extract all occurrences of video IDs enclosed in brackets
    const id = matches
      ? matches[matches.length - 1].replace(/[[\]]/g, '')
      : 'default'; // take the last match and remove brackets or use 'default'
    const directoryPath = path.join(configModule.getJobsPath(), 'info');
    const newImagePath = configModule.getImagePath();

    fs.ensureDirSync(directoryPath); // ensures that the directory exists, if it doesn't it will create it
    const newJsonPath = path.join(directoryPath, `${id}.info.json`); // define the new path

    // Phase 1: Early subfolder detection
    // Determine target channel folder (with subfolder if applicable) BEFORE any moves
    let targetChannelFolder = null;
    let channelSubFolder = null;

    // Check for subfolder override from manual download (passed via environment variable)
    const subfolderOverride = process.env.YOUTARR_SUBFOLDER_OVERRIDE || null;

    // Check for explicit rating override from manual download
    const ratingOverrideEnv = process.env.YOUTARR_OVERRIDE_RATING;

    // Soft fallbacks (playlist defaults); used only when the real channel has no setting.
    // A present hard rating override always wins, so suppress the rating fallback in that case.
    const subfolderFallbackEnv = process.env.YOUTARR_SUBFOLDER_FALLBACK || null;
    const ratingFallbackEnv = process.env.YOUTARR_OVERRIDE_RATING ? null : (process.env.YOUTARR_RATING_FALLBACK || null);

    // Resolve which channel owns this download, in priority order: explicit
    // owner env (channel-page download) > per-video map (playlist download) >
    // tracked channel already associated with this video > the video's own
    // channel_id. The .info.json channel_id alone misses VEVO/Topic uploads,
    // whose auto-generated channel differs from the subscribed channel.
    const ownerChannelId = process.env.YOUTARR_OWNER_CHANNEL_ID
      ? process.env.YOUTARR_OWNER_CHANNEL_ID.trim()
      : null;
    const ownerChannelMap = ownerChannelId ? null : parseOwnerChannelMapEnv();
    const mappedOwnerChannelId = ownerChannelMap && ownerChannelMap[id] ? String(ownerChannelMap[id]).trim() : null;
    const metadataChannelId = jsonData.channel_id ? jsonData.channel_id.trim() : null;
    const explicitOwnerChannelId = ownerChannelId || mappedOwnerChannelId;
    const trackedOwnerChannelId = explicitOwnerChannelId
      ? null
      : await resolveTrackedOwnerChannelId(id, metadataChannelId, walkedChannelIdOf(jsonData));
    let lookupChannelId = explicitOwnerChannelId || trackedOwnerChannelId || metadataChannelId;

    // Always look up channel to apply default rating (independent of subfolder)
    let channelRecord = null;
    if (lookupChannelId) {
      try {
        // Use the centralized models export to ensure proper associations/initialization
        const { Channel } = require('../models');
        const findChannel = (candidateId) => Channel.findOne({
          where: { channel_id: candidateId },
          attributes: ['id', 'channel_id', 'sub_folder', 'title', 'uploader', 'folder_name', 'default_rating', 'enabled', 'skip_video_folder', 'additional_tags', 'description']
        });

        channelRecord = await findChannel(lookupChannelId);
        // An explicit owner with no channels row (the Videos page passes the
        // uploader's id, untracked for a VEVO upload) falls through to the
        // tracked owner lookup instead of ending it.
        if (!channelRecord && explicitOwnerChannelId) {
          const fallbackChannelId = await resolveTrackedOwnerChannelId(id, metadataChannelId, walkedChannelIdOf(jsonData));
          if (fallbackChannelId) {
            lookupChannelId = fallbackChannelId;
            channelRecord = await findChannel(fallbackChannelId);
          }
        }
        const channelId = lookupChannelId;

        logger.info({ channelId, ownerProvided: !!ownerChannelId, found: !!channelRecord }, 'Post-process channel lookup');
        if (channelRecord) {
          logger.info({ channelId, defaultRating: channelRecord.default_rating }, 'Post-process channel default rating');

          // Backfill channel metadata learned from the download. folder_name is the
          // yt-dlp-sanitized directory name; title/uploader use the raw channel name
          // and are only filled when currently empty (e.g. a channel auto-seeded from
          // a playlist with just a channel_id, before the playlist sync captured a
          // channel_name), so an activated/refreshed channel is never clobbered.
          // Only when the record was resolved via the video's own channel_id: the
          // on-disk folder is named after the video's uploader, so for an
          // owner-resolved record (e.g. the artist channel of a VEVO/Topic upload)
          // these values describe a different channel and must not be written.
          const isUploaderChannel = lookupChannelId === metadataChannelId;
          const realChannelName = jsonData.uploader || jsonData.channel || null;
          const channelPatch = {};
          if (isUploaderChannel && actualChannelFolderName && channelRecord.folder_name !== actualChannelFolderName) {
            channelPatch.folder_name = actualChannelFolderName;
          }
          if (isUploaderChannel && realChannelName && !channelRecord.title) channelPatch.title = realChannelName;
          if (isUploaderChannel && realChannelName && !channelRecord.uploader) channelPatch.uploader = realChannelName;
          if (Object.keys(channelPatch).length > 0) {
            try {
              await Channel.update(channelPatch, { where: { id: channelRecord.id } });
              Object.assign(channelRecord, channelPatch);
              logger.info({ channelId, patch: channelPatch }, 'Post-process backfilled channel metadata');
            } catch (updateErr) {
              logger.error({ err: updateErr }, 'Post-process error updating channel metadata');
            }
          }
        } else {
          logger.info({ channelId }, 'Post-process channel not found; assuming no channel default rating');
        }
      } catch (err) {
        logger.error({ err }, 'Post-process error looking up channel');
      }
    }

    // The owner when it is not the uploader, saved with the info.json so the
    // row (and a row recovery or library repair rebuilds) keeps its channel.
    if (channelRecord && channelRecord.channel_id && channelRecord.channel_id !== metadataChannelId) {
      jsonData._owner_channel_id = channelRecord.channel_id;
    }

    // Only an enabled channel contributes routing settings (rating, subfolder). A disabled
    // channel is invisible in the UI, so treat it as untracked and fall through to the
    // playlist fallback -> global. channelRecord above is still used for metadata backfill
    // regardless of enabled state.
    const settingsChannelRecord = channelRecord && channelRecord.enabled ? channelRecord : null;

    // Merge per-channel custom tags into jsonData.tags (prepended, before YouTube tags)
    // so the AtomicParsley --keyword args and the NFO writer below pick them up.
    // YouTube tags duplicating a custom tag are dropped (case-insensitive), otherwise a
    // custom tag like "Minecraft" on a video YouTube already tagged "minecraft" would be
    // embedded twice.
    if (settingsChannelRecord && settingsChannelRecord.additional_tags) {
      const customTags = parseAdditionalTags(settingsChannelRecord.additional_tags);
      if (customTags.length > 0) {
        const customTagSet = new Set(customTags.map(t => t.toLowerCase()));
        jsonData.tags = [
          ...customTags,
          ...(jsonData.tags || []).filter(t => !customTagSet.has(t.toLowerCase())),
        ];
      }
    }

    // Outgoing layout: in per-video mode, resolve flat-vs-subfolder from the
    // video's real channel (hard override -> channel tri-state -> global);
    // fixed mode keeps the per-job layout. Incoming per-video layout is always
    // nested, so the only conversion ever performed is nested -> flat.
    const outgoingFlat = perVideoStructure
      ? downloadSettingsResolver.resolveSkipVideoFolder({
        override: skipVideoFolderOverrideEnv === undefined
          ? {}
          : { skipVideoFolder: skipVideoFolderOverrideEnv === 'true' },
        channel: settingsChannelRecord,
        config: configModule.getConfig(),
      })
      : isFlatMode;
    logger.info({ perVideoStructure, incomingFlat: isFlatMode, outgoingFlat }, 'Post-process resolved file structure');

    // Determine effective rating using strict priority order:
    // 1. Manual Override
    // 2. Channel Default
    // 3. Mapped Metadata
    // 4. NR
    const manualOverride = (ratingOverrideEnv !== undefined && ratingOverrideEnv !== null && ratingOverrideEnv !== '')
      ? ratingOverrideEnv
      : undefined;

    const effectiveRating = ratingMapper.determineEffectiveRating(
      jsonData,
      settingsChannelRecord ? settingsChannelRecord.default_rating : null,
      manualOverride,
      ratingFallbackEnv
    );

    jsonData.normalized_rating = effectiveRating.normalized_rating;
    jsonData.rating_source = effectiveRating.rating_source;

    // Log the decision
    if (jsonData.normalized_rating) {
      logger.info({ rating: jsonData.normalized_rating, source: jsonData.rating_source }, 'Post-process applied rating');
    } else {
      logger.info({ source: jsonData.rating_source || 'None' }, 'Post-process no rating applied');
    }

    // An empty layout cache would save a TV channel's video as a regular video
    // in its TV folder, so a failed load gets one more try before routing.
    if (!layoutsLoaded) {
      layoutsLoaded = await libraryLayouts.load();
      if (!layoutsLoaded) {
        logger.error('[Post-Process] Could not load folder layouts; saving this video by its folder settings');
      }
    }

    // A duplicate episode downloaded after all keeps the download's archive
    // line and loses Youtarr's ignore, wherever it is saved. Duplicates exist
    // only on installs with a TV shows folder.
    if (libraryLayouts.hasTvFolders()) {
      try {
        await episodeConflicts.noteDownloaded(id);
      } catch (err) {
        logger.warn({ err, id }, '[Post-Process] Could not update the duplicate record of a downloaded episode');
      }
    }

    // Per-video destination; see resolveDestination for the full contract. It
    // gets the owner's row whether or not it is enabled: a TV channel's video
    // is an episode either way, and routing itself counts only an enabled
    // channel's folder for a regular video.
    const destination = routing.resolveDestination({
      hardOverride: subfolderOverride,
      channelRecord,
      softFallback: subfolderFallbackEnv,
      globalDefault: configModule.getDefaultSubfolder(),
    });

    // TV layout: the episode's show, number and file name. Throws rather
    // than save an episode as a regular video in a TV folder.
    let tvPlacement = null;
    if (destination.layout === LAYOUT_TV) {
      try {
        tvPlacement = await episodePlacement.planEpisode({
          youtubeId: id,
          info: jsonData,
          channelId: channelRecord.channel_id,
          channelRecord,
          libraryFolder: destination.libraryFolder,
          uploaderFolderName: actualChannelFolderName,
        });
      } catch (err) {
        logger.error({ err, id }, '[Post-Process] Could not place the video as a TV episode');
        throw err;
      }
      logger.info({ seasonDir: tvPlacement.seasonDir, stem: tvPlacement.stem }, 'Post-process placing the video as a TV episode');
    } else {
      // A 'main-folder' redirect can also end in the main folder (an empty
      // default folder), so the message names where the video goes, not a move.
      if (destination.redirectedFrom) {
        logger.warn(
          { id, redirectedFrom: destination.redirectedFrom, subfolder: destination.subfolder },
          destination.subfolder
            ? '[Post-Process] This folder choice is not available; saving to the default folder instead'
            : '[Post-Process] This folder choice is not available; saving to the main folder instead'
        );
      }
      channelSubFolder = destination.subfolder;
      if (channelSubFolder) {
        const baseDir = configModule.directoryPath;
        targetChannelFolder = buildChannelPath(baseDir, channelSubFolder, actualChannelFolderName);
      }
      logger.info({ subfolder: channelSubFolder }, 'Post-process resolved target subfolder');
    }
    // Final name of one of this video's files (episodes are renamed to the stem).
    const finalFileName = (filePath) => (tvPlacement
      ? episodeFileName(path.basename(filePath), id, tvPlacement.stem)
      : path.basename(filePath));

    // Phase 2: Calculate the final path for _actual_filepath with subfolder if applicable
    // Downloads always go to temp first, so we need to store the FINAL path, not the temp path
    let finalVideoPathForJson;

    if (tvPlacement) {
      finalVideoPathForJson = path.join(tvPlacement.seasonDir, finalFileName(videoPath));
    } else if (targetChannelFolder) {
      // Channel has subfolder - calculate path with subfolder included
      const videoFileName = path.basename(videoPath);
      if (outgoingFlat) {
        finalVideoPathForJson = path.join(targetChannelFolder, videoFileName);
      } else {
        const videoDirectoryName = path.basename(videoDirectory);
        finalVideoPathForJson = path.join(targetChannelFolder, videoDirectoryName, videoFileName);
      }
    } else {
      // No subfolder - use standard temp-to-final conversion
      const standardFinalPath = tempPathManager.convertTempToFinal(videoPath);
      if (outgoingFlat && !isFlatMode) {
        // Incoming nested, outgoing flat: hoist the file out of its video folder
        finalVideoPathForJson = path.join(
          path.dirname(path.dirname(standardFinalPath)),
          path.basename(standardFinalPath)
        );
      } else {
        finalVideoPathForJson = standardFinalPath;
      }
    }

    // Add the actual video filepath to the JSON data before moving it
    // IMPORTANT: This should always be the final path, never the temp path
    jsonData._actual_filepath = finalVideoPathForJson;
    fs.writeFileSync(jsonPath, JSON.stringify(jsonData, null, 2));

    fs.moveSync(jsonPath, newJsonPath, { overwrite: true }); // move the file

    // Generate NFO file for Jellyfin/Kodi/Emby compatibility if enabled
    // (episodes get an episode NFO once their files are in place)
    if (!tvPlacement && shouldWriteVideoNfoFiles()) {
      nfoGenerator.writeVideoNfoFile(videoPath, jsonData);
    }

    // Check if this is an audio file (MP3) - skip video-specific metadata embedding
    const isAudioFile = parsedPath.ext.toLowerCase() === '.mp3';

    // Detect companion video file for dual-format downloads (video_mp3 mode)
    // When yt-dlp runs with --extract-audio --keep-video, it produces both MP4 and MP3
    // but only calls --exec for the final MP3 file. We need to track the MP4 as well.
    let companionVideoPath = null;
    if (isAudioFile) {
      const potentialVideoPath = path.join(parsedPath.dir, parsedPath.name + '.mp4');
      if (fs.existsSync(potentialVideoPath)) {
        companionVideoPath = potentialVideoPath;
        logger.info({ audioPath: videoPath, videoPath: companionVideoPath },
          '[Post-Process] Dual-format download detected (video_mp3 mode)');
      }
    }

    // Downloads keep MP3 out of TV folders; an MP3 that still arrives is
    // placed as the episode, which TV library scanners skip.
    if (tvPlacement && isAudioFile && !companionVideoPath) {
      logger.warn({ id, seasonDir: tvPlacement.seasonDir }, '[Post-Process] MP3-only download saved as a TV episode; media servers show no video for it');
    }

    // MP3 files carry yt-dlp's own embedded tags, so AtomicParsley only runs
    // against an MP4: the download itself, or the companion in video_mp3 mode.
    const tvEpisodeTags = tvPlacement
      ? { showName: tvPlacement.show.name, episodeTitle: tvPlacement.assignment.episodeTitle }
      : null;
    if (companionVideoPath) {
      embedVideoMetadata(companionVideoPath, jsonData, tvEpisodeTags);
    } else if (isAudioFile) {
      logger.info('[Post-Process] Audio file detected, skipping video metadata embedding');
    } else {
      embedVideoMetadata(videoPath, jsonData, tvEpisodeTags);
    }

    if (fs.existsSync(imagePath)) {
      // check if image thumbnail exists
      const newImageFullPath = path.join(newImagePath, `videothumb-${id}.jpg`); // define the new path for image thumbnail
      const newImageFullPathSmall = path.join(
        newImagePath,
        `videothumb-${id}-small.jpg`
      ); // define the new path for image thumbnail
      copySyncWithFallback(imagePath, newImageFullPath, { overwrite: true }); // copy the image thumbnail

      // Resize the image using ffmpeg with proper settings to avoid deprecated format warnings
      // Using -loglevel error to suppress the deprecated pixel format warnings but still show actual errors
      try {
        // Argument list, never a shell string: the ID in these paths is read
        // from the downloaded file's name.
        execFileSync(
          configModule.ffmpegPath,
          ['-loglevel', 'error', '-y', '-i', newImageFullPath, '-vf', 'scale=iw*0.5:ih*0.5', '-q:v', '2', newImageFullPathSmall],
          { stdio: 'inherit' }
        );
        fs.rename(newImageFullPathSmall, newImageFullPath);
        logger.info('Image resized successfully');
      } catch (err) {
        logger.error({ err }, 'Error resizing image');
      }
    }

    // Set the file timestamps to match the upload date
    if (uploadDate) {
      // Set timestamp for the video/audio file (whatever was passed to post-processor)
      if (fs.existsSync(videoPath)) {
        try {
          fs.utimesSync(videoPath, uploadDate, uploadDate);
          logger.info({ timestamp: uploadDate.toISOString() }, 'Set primary file timestamp');
        } catch (err) {
          logger.warn({ err }, 'Error setting primary file timestamp');
        }
      }

      // Set timestamp for companion video file (dual-format downloads)
      if (companionVideoPath && fs.existsSync(companionVideoPath)) {
        try {
          fs.utimesSync(companionVideoPath, uploadDate, uploadDate);
          logger.info({ timestamp: uploadDate.toISOString() }, 'Set companion video timestamp');
        } catch (err) {
          logger.warn({ err }, 'Error setting companion video timestamp');
        }
      }

      // Set timestamp for the thumbnail
      if (fs.existsSync(imagePath)) {
        try {
          fs.utimesSync(imagePath, uploadDate, uploadDate);
          logger.info({ timestamp: uploadDate.toISOString() }, 'Set thumbnail timestamp');
        } catch (err) {
          logger.warn({ err }, 'Error setting thumbnail timestamp');
        }
      }

      // Set timestamp for the directory
      if (fs.existsSync(videoDirectory)) {
        try {
          fs.utimesSync(videoDirectory, uploadDate, uploadDate);
          logger.info({ timestamp: uploadDate.toISOString() }, 'Set directory timestamp');
        } catch (err) {
          logger.warn({ err }, 'Error setting directory timestamp');
        }
      }
    }

    // Phase 3: Move files from temp to final location
    // Downloads are always staged in temp, so we move to final location here
    // This handles subfolder routing atomically (one move instead of two)
    let finalVideoPath = videoPath;
    let movedChannelFolderPath = null;

    if (tvPlacement) {
      const { seasonDir, stem, showDir } = tvPlacement;
      // Ask before creating the show folder, as the branch below does for a
      // channel folder.
      const libraryBlock = await channelFolderBlock(showDir);
      if (libraryBlock) {
        await refuseUnavailableDestination(libraryBlock, id, seasonDir);
        return;
      }

      logger.info({ from: videoDirectory, to: seasonDir }, '[Post-Process] Moving episode files');
      try {
        await removeYtdlpIntermediates(videoDirectory);
        // Keep the preferred subtitle track(s) per language before the files
        // are renamed to the episode stem (see the branch below).
        // Best effort: a leftover extra subtitle must never block the move.
        try {
          const filesInDir = await fs.readdir(videoDirectory);
          await pruneSubtitleSidecars(videoDirectory, filesInDir, id, jsonData);
        } catch (err) {
          logger.warn({ err, videoDirectory }, '[Post-Process] Subtitle pruning failed; keeping every subtitle file');
        }
        const newVideoPath = isAudioFile ? companionVideoPath : videoPath;
        await episodePlacement.moveEpisodeFiles({
          sourceDir: videoDirectory, youtubeId: id, seasonDir, stem,
          mediaFile: parsedPath.base, videoFile: newVideoPath && path.basename(newVideoPath),
        });
        if (tempPathManager.isTempPath(videoPath)) {
          await cleanupEmptyParents(videoDirectory, tempPathManager.getTempBasePath());
        }
        finalVideoPath = path.join(seasonDir, finalFileName(videoPath));
        movedChannelFolderPath = showDir;
      } catch (error) {
        logger.error({ err: error, src: videoDirectory, dest: seasonDir }, '[Post-Process] ERROR moving episode files');
        process.exit(1);
        return;
      }
      if (!fs.existsSync(finalVideoPath)) {
        logger.error({ finalVideoPath }, '[Post-Process] Final episode file doesn\'t exist after move');
        process.exit(1);
        return;
      }
    } else if (tempPathManager.isTempPath(videoPath)) {
      logger.info({ isFlatMode }, '[Post-Process] Moving files from temp to final location');

      // Calculate target video directory based on subfolder setting
      const videoDirectoryName = path.basename(videoDirectory);
      const videoFileName = path.basename(videoPath);
      let targetVideoDirectory;
      let targetChannelFolderForMove;

      if (targetChannelFolder) {
        targetVideoDirectory = outgoingFlat
          ? targetChannelFolder
          : path.join(targetChannelFolder, videoDirectoryName);
        targetChannelFolderForMove = targetChannelFolder;
        console.log(`[Post-Process] Moving to subfolder location: ${channelSubFolder}`);
      } else {
        // No subfolder - move to standard location
        const standardFinalPath = tempPathManager.convertTempToFinal(videoPath);
        // standardFinalPath mirrors the INCOMING temp layout; derive the
        // channel folder from that layout before applying the outgoing one.
        targetChannelFolderForMove = isFlatMode
          ? path.dirname(standardFinalPath)
          : path.dirname(path.dirname(standardFinalPath));
        targetVideoDirectory = outgoingFlat
          ? targetChannelFolderForMove
          : path.join(targetChannelFolderForMove, videoDirectoryName);
      }

      logger.info({ from: videoDirectory, to: targetVideoDirectory, isFlatMode }, '[Post-Process] Moving video directory');

      // The download pause is only checked when a job starts, and never for a
      // `__subfolder`. A share that is down leaves a bare mount point here, and
      // a channel folder created on it would make the folder look like the
      // library to every later check. Ask before creating one.
      const libraryBlock = await channelFolderBlock(targetChannelFolderForMove);
      if (libraryBlock) {
        await refuseUnavailableDestination(libraryBlock, id, targetVideoDirectory);
        return;
      }

      try {
        // Ensure parent channel directory exists (with retries for NFS/cross-filesystem transient errors)
        await ensureDirWithRetries(targetChannelFolderForMove, { retries: 5, delayMs: 500 });

        const filesInDir = await removeYtdlpIntermediates(videoDirectory);

        // yt-dlp is asked for every regional and script variant of each
        // selected subtitle language and cannot prefer an uploaded "en-GB"
        // over the auto-generated "en", so keep the preferred track(s) per
        // language here.
        // Best effort: a leftover extra subtitle must never block the move.
        try {
          await pruneSubtitleSidecars(videoDirectory, filesInDir, id, jsonData);
        } catch (err) {
          logger.warn({ err, videoDirectory }, '[Post-Process] Subtitle pruning failed; keeping every subtitle file');
        }

        if (outgoingFlat) {
          // Flat mode: move individual files from temp channel folder to final channel folder
          // Filter by video ID to avoid moving files belonging to other downloads
          const allFilesInDir = await fs.readdir(videoDirectory);
          const updatedFilesInDir = allFilesInDir.filter(file => isFileForVideo(file, id));
          for (const file of updatedFilesInDir) {
            const srcPath = path.join(videoDirectory, file);
            const destPath = path.join(targetVideoDirectory, file);
            // Overwrite if the file already exists at destination
            if (await fs.pathExists(destPath)) {
              logger.warn({ destPath }, '[Post-Process] Target file already exists, overwriting');
              await fs.remove(destPath);
            }
            await moveWithRetries(srcPath, destPath, { retries: 5, delayMs: 500 });
            logger.info({ file }, '[Post-Process] Moved file (flat mode)');
          }

          // Update paths to reflect final locations
          finalVideoPath = path.join(targetVideoDirectory, videoFileName);

          logger.info({ targetVideoDirectory }, '[Post-Process] Successfully moved files to final location (flat mode)');
        } else {
          // Nested mode: move the entire video directory atomically

          // Check if target video directory already exists (rare, but handle gracefully)
          const targetExists = await fs.pathExists(targetVideoDirectory);

          if (targetExists) {
            logger.warn({ targetVideoDirectory }, '[Post-Process] Target directory already exists, removing before move');
            await fs.remove(targetVideoDirectory);
          }

          // Move the entire video directory from temp to final location (with retries for NFS/cross-filesystem transient errors)
          await moveWithRetries(videoDirectory, targetVideoDirectory, { retries: 5, delayMs: 500 });

          // Update paths to reflect final locations
          finalVideoPath = path.join(targetVideoDirectory, videoFileName);

          logger.info({ targetVideoDirectory }, '[Post-Process] Successfully moved to final location');
        }

        // Clean up empty parent directories in the temp path (e.g., empty channel folder)
        const tempBasePath = tempPathManager.getTempBasePath();
        const parentDir = (outgoingFlat && !isFlatMode)
          ? videoDirectory
          : (isFlatMode ? videoDirectory : path.dirname(videoDirectory));
        await cleanupEmptyParents(parentDir, tempBasePath);
        movedChannelFolderPath = targetChannelFolderForMove;

        // Verify the final file exists
        if (!fs.existsSync(finalVideoPath)) {
          logger.error({ finalVideoPath }, '[Post-Process] Final video file doesn\'t exist after move');
          process.exit(1);
        }

      } catch (error) {
        logger.error({
          error: error.message,
          code: error.code,
          syscall: error.syscall,
          src: videoDirectory,
          dest: targetVideoDirectory
        }, '[Post-Process] ERROR during move operation (all retries exhausted)');
        logger.error({ videoDirectory }, '[Post-Process] Files remain in temp location');
        // Log filesystem diagnostics to help debug NFS/permission issues
        // Use async stat with timeout to avoid hanging on stale NFS mounts
        try {
          const parentDir = path.dirname(targetVideoDirectory);
          const statPromise = require('fs').promises.stat(parentDir);
          const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('stat timed out')), 5000)
          );
          const parentStats = await Promise.race([statPromise, timeoutPromise]);
          logger.error({
            parentDir,
            mode: parentStats.mode.toString(8),
            uid: parentStats.uid,
            gid: parentStats.gid
          }, '[Post-Process] Target parent directory permissions');
        } catch (diagErr) {
          logger.error({ diagErr: diagErr.message }, '[Post-Process] Could not read target parent directory stats');
        }
        process.exit(1);
      }
    }

    // Update the JSON file with the final path (after all moves are complete)
    // This ensures videoMetadataProcessor gets the correct location
    try {
      // Handle dual-format downloads (video_mp3 mode): track both video and audio paths
      if (isAudioFile && companionVideoPath) {
        // Calculate final path for companion video (same directory as the audio file)
        const finalCompanionVideoPath = path.join(
          path.dirname(finalVideoPath),
          finalFileName(companionVideoPath)
        );

        // Store both paths for videoMetadataProcessor
        jsonData._actual_video_filepath = finalCompanionVideoPath;
        jsonData._actual_audio_filepath = finalVideoPath;
        // Keep _actual_filepath as video for backward compatibility
        jsonData._actual_filepath = finalCompanionVideoPath;

        logger.info({
          videoPath: finalCompanionVideoPath,
          audioPath: finalVideoPath
        }, '[Post-Process] Updated dual-format paths in JSON');
      } else if (isAudioFile) {
        // Audio-only download (mp3_only mode)
        jsonData._actual_audio_filepath = finalVideoPath;
        jsonData._actual_filepath = finalVideoPath;
        logger.info({ finalVideoPath }, '[Post-Process] Updated _actual_filepath in JSON (audio-only)');
      } else {
        // Standard video download
        jsonData._actual_video_filepath = finalVideoPath;
        jsonData._actual_filepath = finalVideoPath;
        logger.info({ finalVideoPath }, '[Post-Process] Updated _actual_filepath in JSON');
      }

      fs.writeFileSync(newJsonPath, JSON.stringify(jsonData, null, 2));
    } catch (jsonErr) {
      logger.error({ err: jsonErr }, '[Post-Process] Error updating JSON file with final path');
      // Don't fail the process, but log the error
    }

    if (tvPlacement) {
      try {
        await episodePlacement.writeEpisodeMetadata({
          placement: tvPlacement,
          info: jsonData,
          showPlot: channelRecord ? channelRecord.description : null,
        });
      } catch (err) {
        logger.warn({ err, id }, '[Post-Process] Error writing episode NFO files');
      }
    }

    // Create fanart.jpg in video folder if enabled (for Plex background image on compatible clients)
    // This complements the poster.jpg (which comes from channel thumbnail)
    if (shouldWriteVideoFanart()) {
      try {
        const videoDir = path.dirname(finalVideoPath);
        const videoBaseName = path.parse(finalVideoPath).name; // filename without extension
        const finalImagePath = path.join(videoDir, `${videoBaseName}.jpg`);
        const fanartPath = path.join(videoDir, `${videoBaseName}-fanart.jpg`);

        // Copy the video thumbnail as fanart (if the thumbnail exists in the final location and -fanart doesn't already exist)
        if (fs.existsSync(finalImagePath) && !fs.existsSync(fanartPath)) {
          copySyncWithFallback(finalImagePath, fanartPath);
          logger.info({ fanartPath }, '[Post-Process] Created video fanart file');
        } else {
          logger.debug({ finalImagePath }, '[Post-Process] No image copied for fanart creation');
        }
      } catch (err) {
        logger.warn({ err }, '[Post-Process] Error creating video fanart');
        // Don't fail the process, but log the warning
      }
    }

    // Create -backdrop.jpg beside the video if enabled (Emby/Jellyfin background art)
    if (shouldWriteBackdropImages()) {
      try {
        const videoDir = path.dirname(finalVideoPath);
        const videoBaseName = path.parse(finalVideoPath).name;
        const finalImagePath = path.join(videoDir, `${videoBaseName}.jpg`);
        const backdropPath = path.join(videoDir, `${videoBaseName}-backdrop.jpg`);

        if (fs.existsSync(finalImagePath) && !fs.existsSync(backdropPath)) {
          copySyncWithFallback(finalImagePath, backdropPath);
          logger.info({ backdropPath }, '[Post-Process] Created video backdrop file');
        } else {
          logger.debug({ finalImagePath }, '[Post-Process] No image copied for backdrop creation');
        }
      } catch (err) {
        logger.warn({ err }, '[Post-Process] Error creating video backdrop');
      }
    }

    // Copy channel thumbnail as poster.jpg to channel folder (must be done AFTER all moves)
    // Use the channel folder the move wrote to; without a move, derive it from
    // the final video path (in flat mode, the file is directly in the channel folder)
    const finalChannelFolderPath = movedChannelFolderPath || (outgoingFlat
      ? path.dirname(finalVideoPath)
      : path.dirname(path.dirname(finalVideoPath)));
    // A show's art is its owner channel's, which is not the uploader for a
    // VEVO/Topic upload routed to the owner's show.
    const artChannelId = tvPlacement ? tvPlacement.show.channel_id : jsonData.channel_id;
    if (artChannelId) {
      if (tvPlacement && tvPlacement.show.kind === KIND_TITLE_SHOW) {
        await writeTitleShowPoster(tvPlacement, { youtubeId: id, filePath: finalVideoPath, uploadDate: jsonData.upload_date || null });
      } else {
        await copyChannelPosterIfNeeded(artChannelId, finalChannelFolderPath);
      }
      await copyChannelBackdropIfNeeded(artChannelId, finalChannelFolderPath);
    }

    // Save to the videos + channelvideos tables now so listing pages can show
    // this video mid-batch. The end-of-batch save still runs; a failure here
    // must not fail the download.
    if (activeJobId) {
      try {
        const persisted = await videoPersistence.persistDownloadedVideoForJob({
          jobId: activeJobId,
          youtubeId: id,
          protect: process.env.YOUTARR_PROTECT_VIDEOS === 'true',
        });
        if (persisted) {
          // Control marker, not a log line: stdout flows through yt-dlp to
          // YtdlpOutputRouter, which broadcasts videosUpdated to the listing pages.
          process.stdout.write(`${VIDEO_PERSISTED_MARKER}${id}\n`);
        }
      } catch (err) {
        logger.error({ err, id }, 'Error persisting downloaded video during post-processing');
      }
    }

    // Mark this video as completed in the JobVideoDownload tracking table
    // IMPORTANT: Always use final path in database, never temp path
    if (activeJobId) {
      try {
        const [updatedCount] = await JobVideoDownload.update(
          { status: 'completed', file_path: finalVideoPath },
          {
            where: {
              job_id: activeJobId,
              youtube_id: id
            }
          }
        );
        if (updatedCount > 0) {
          logger.info({ id, activeJobId, finalVideoPath }, 'Marked video as completed in tracking');
        }
      } catch (err) {
        logger.error({ err, id }, 'Error updating JobVideoDownload status');
        // Don't fail the entire post-processing if this fails
      }
    } else {
      logger.warn({ id }, 'Job ID not available while marking video as completed; skipping tracking update');
    }
  }
})().catch(err => {
  logger.error({ err }, 'Error in post-processing');
  process.exit(1);
});

configModule.stopWatchingConfig();
