const fs = require('fs-extra');
const fsPromises = fs.promises;
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const configModule = require('../configModule');
const logger = require('../../logger');
const {
  copySyncWithFallback,
  resolveEffectiveSubfolder,
  buildChannelPath,
  resolveChannelFolderName,
} = require('../filesystem');
const channelYtdlpExecutor = require('./channelYtdlpExecutor');
const { channelTvFolder, showDirectory } = require('../tvShows/channelFolders');
const { findChannelShow } = require('../tvShows/showStore');
const { CHANNEL_THUMBNAIL_SCALE_FILTER } = require('../constants/channelThumbnail');

// How long the channel list skips a channel whose folder images it has checked.
const LIST_BACKFILL_RECHECK_MS = 15 * 60 * 1000;

class ChannelThumbnails {
  constructor() {
    // channel_id -> when the channel list last checked its folder images
    this.listBackfillCheckedAt = new Map();
    this.listBackfillSettingsKey = null;
  }

  /**
   * Which channel folder images the current settings ask for.
   * @returns {{ shouldWritePosters: boolean, shouldWriteBackdrops: boolean }}
   */
  getFolderImageSettings() {
    const config = configModule.getConfig() || {};
    return {
      shouldWritePosters: config.writeChannelPosters !== false,
      shouldWriteBackdrops: config.writeBackdropImages === true,
    };
  }

  /**
   * Resize channel thumbnail image
   * @param {string} channelId - Channel ID
   * @returns {Promise<void>}
   */
  async resizeChannelThumbnail(channelId) {
    const imagePath = configModule.getImagePath();
    const realImagePath = path.join(
      imagePath,
      `channelthumb-${channelId}.jpg`
    );
    const smallImagePath = path.join(
      imagePath,
      `channelthumb-${channelId}-small.jpg`
    );

    try {
      // Argument array, no shell: paths containing quotes, $ or backticks stay literal.
      await promisify(execFile)(configModule.ffmpegPath, [
        '-loglevel', 'error', '-y',
        '-i', realImagePath,
        '-vf', CHANNEL_THUMBNAIL_SCALE_FILTER,
        '-q:v', '2',
        smallImagePath,
      ]);
      await fsPromises.rename(smallImagePath, realImagePath);
      logger.debug({ channelId }, 'Channel thumbnail resized successfully');
    } catch (err) {
      logger.error({ err, channelId, imagePath: realImagePath }, 'Error resizing channel thumbnail');
    }
  }

  /**
   * Extract the avatar thumbnail URL from channel metadata
   * @param {Object} channelData - Channel metadata from yt-dlp
   * @returns {string|null} - Avatar thumbnail URL or null if not found
   */
  extractAvatarThumbnailUrl(channelData) {
    if (!channelData.thumbnails || !Array.isArray(channelData.thumbnails)) {
      return null;
    }
    // Prefer 900x900 (height and width), then any square dimension thumb, then avatar_uncropped
    // (avatar_uncropped last since it is good, but usually HUGE)
    const avatarThumb = channelData.thumbnails.find(t => t.width === 900 && t.height === 900)
      || channelData.thumbnails.find(t => t.width && t.height && t.width === t.height)
      || channelData.thumbnails.find(t => t.id === 'avatar_uncropped');
    logger.info({ channelId: channelData.channel_id, avatarThumb }, 'Extracted avatar thumbnail URL');
    return avatarThumb?.url || null;
  }

  /**
   * Extract the uncropped banner URL from channel metadata
   * @param {Object} channelData - Channel metadata from yt-dlp or the YouTube API
   * @returns {string|null} - Banner URL or null if the channel has no banner
   */
  extractBannerThumbnailUrl(channelData) {
    if (!channelData.thumbnails || !Array.isArray(channelData.thumbnails)) {
      return null;
    }
    const bannerThumb = channelData.thumbnails.find(t => t.id === 'banner_uncropped');
    return bannerThumb?.url || null;
  }

  /**
   * Download an image from a URL into the image cache directory
   * @param {string} imageUrl - Direct URL to the image
   * @param {string} targetFileName - File name to write inside the image directory
   * @returns {Promise<void>}
   */
  async downloadImageToFile(imageUrl, targetFileName) {
    const https = require('https');
    const http = require('http');
    const imageDir = configModule.getImagePath();
    const imagePath = path.join(imageDir, targetFileName);

    return new Promise((resolve, reject) => {
      const protocol = imageUrl.startsWith('https') ? https : http;
      const file = fs.createWriteStream(imagePath);
      // Set once this attempt finishes or hands off to a redirect, which
      // writes the same path: later errors from this attempt must leave it.
      let settled = false;

      // Everything below runs in stream and socket callbacks, where a throw
      // is an uncaught exception that ends the process, so nothing may throw.
      const removePartialFile = () => {
        try {
          fs.unlinkSync(imagePath);
        } catch (err) {
          if (err.code !== 'ENOENT') {
            logger.warn({ err, imagePath }, 'Could not remove partial image download');
          }
        }
      };

      let req;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        // Also releases the connection: after a failed file write the
        // response sits paused, holding the socket until the timeout.
        if (req) req.destroy();
        file.close();
        removePartialFile();
        reject(err);
      };

      file.on('error', fail);

      req = protocol.get(imageUrl, { timeout: 15000 }, (response) => {
        // Node reports a connection lost mid-body ("aborted") only to an
        // error listener; without one this promise would never settle.
        response.on('error', fail);

        // Handle redirects
        if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
          settled = true;
          response.resume();
          file.close();
          removePartialFile();
          return this.downloadImageToFile(response.headers.location, targetFileName)
            .then(resolve)
            .catch(reject);
        }

        if (response.statusCode !== 200) {
          response.resume();
          return fail(new Error(`Failed to download thumbnail: HTTP ${response.statusCode}`));
        }

        response.pipe(file);
        file.on('finish', () => {
          settled = true;
          file.close();
          logger.debug({ targetFileName, imagePath }, 'Image downloaded via HTTP');
          resolve();
        });
      });

      req.on('timeout', () => {
        req.destroy();
        fail(new Error('Thumbnail download timed out'));
      });

      req.on('error', fail);
    });
  }

  /**
   * Download channel thumbnail using yt-dlp (fallback method)
   * @param {string} channelUrl - Channel URL
   * @returns {Promise<void>}
   */
  async downloadChannelThumbnailViaYtdlp(channelUrl) {
    const YtdlpCommandBuilder = require('../download/ytdlpCommandBuilder');
    const imageDir = configModule.getImagePath();
    const imagePath = path.join(
      imageDir,
      'channelthumb-%(channel_id)s.jpg'
    );

    const args = YtdlpCommandBuilder.buildThumbnailDownloadArgs(channelUrl, imagePath);
    await channelYtdlpExecutor.executeYtDlpCommand(args);
  }

  /**
   * Process channel thumbnail (download and resize)
   * @param {Object} channelData - Channel metadata containing thumbnails array
   * @param {string} channelId - Channel ID
   * @param {string} channelUrl - Channel URL (fallback for yt-dlp download)
   * @returns {Promise<void>}
   */
  async processChannelThumbnail(channelData, channelId, channelUrl) {
    const thumbnailUrl = this.extractAvatarThumbnailUrl(channelData);
    logger.info({ channelId, thumbnailUrl }, 'Processing channel thumbnail');

    if (thumbnailUrl) {
      try {
        await this.downloadImageToFile(thumbnailUrl, `channelthumb-${channelId}.jpg`);
      } catch (err) {
        logger.warn({ err, channelId }, 'Failed to download thumbnail via HTTP, falling back to yt-dlp');
        await this.downloadChannelThumbnailViaYtdlp(channelUrl);
      }
    } else {
      logger.info({ channelId }, 'No avatar thumbnail URL found in metadata, using yt-dlp');
      await this.downloadChannelThumbnailViaYtdlp(channelUrl);
    }

    await this.resizeChannelThumbnail(channelId);
  }

  /**
   * Cache the channel banner image (used for backdrop.jpg generation).
   * Best-effort: never throws.
   * @param {Object} channelData - Channel metadata containing thumbnails array
   * @param {string} channelId - Channel ID
   * @returns {Promise<void>}
   */
  async processChannelBanner(channelData, channelId) {
    const bannerUrl = this.extractBannerThumbnailUrl(channelData);
    if (!bannerUrl) {
      logger.debug({ channelId }, 'No banner_uncropped thumbnail in channel metadata, skipping banner cache');
      return;
    }
    try {
      await this.downloadImageToFile(bannerUrl, `channelbanner-${channelId}.jpg`);
      logger.info({ channelId }, 'Channel banner cached');
    } catch (err) {
      logger.warn({ err, channelId }, 'Failed to download channel banner');
    }
  }

  /**
   * Backfill poster.jpg and backdrop.jpg files for existing channel folders.
   * @param {Array} channels - Array of channel database records
   * @returns {Promise<void>}
   */
  async backfillChannelImages(channels) {
    try {
      const { shouldWritePosters, shouldWriteBackdrops } = this.getFolderImageSettings();

      if (!shouldWritePosters && !shouldWriteBackdrops) {
        return;
      }

      const outputDir = configModule.directoryPath;
      const imageDir = configModule.getImagePath();

      // Async checks only: on a slow mount the synchronous ones held the
      // event loop, and every other request, for milliseconds per channel.
      if (!outputDir || !(await fs.pathExists(outputDir))) {
        return;
      }

      for (const channel of channels) {
        if (!channel.channel_id) continue;

        const channelFolderName = resolveChannelFolderName(channel);
        if (!channelFolderName) continue;

        // Channels can live under a __subfolder (explicit or via the global
        // default); resolve the real folder path the same way downloads do.
        // A TV channel's art belongs in its show folder, once it has a show.
        let channelFolderPath;
        try {
          if (channelTvFolder(channel)) {
            const show = await findChannelShow(channel.channel_id);
            if (!show) continue;
            channelFolderPath = showDirectory(show);
          } else {
            const subfolder = resolveEffectiveSubfolder(channel.sub_folder, configModule.getDefaultSubfolder());
            channelFolderPath = buildChannelPath(outputDir, subfolder, channelFolderName);
          }
        } catch (pathErr) {
          logger.warn({ err: pathErr, channelId: channel.channel_id }, 'Skipping channel with unresolvable folder path during image backfill');
          continue;
        }
        if (!(await fs.pathExists(channelFolderPath))) continue;

        if (shouldWritePosters) {
          await this.copyChannelImageIfMissing(
            path.join(imageDir, `channelthumb-${channel.channel_id}.jpg`),
            path.join(channelFolderPath, 'poster.jpg'),
            channelFolderName
          );
        }
        if (shouldWriteBackdrops) {
          await this.copyChannelImageIfMissing(
            path.join(imageDir, `channelbanner-${channel.channel_id}.jpg`),
            path.join(channelFolderPath, 'backdrop.jpg'),
            channelFolderName
          );
        }
      }
    } catch (err) {
      logger.error({ err }, 'Error during channel image backfill');
    }
  }

  /**
   * Backfill for the channel list, which must not wait on the disk: returns at
   * once and checks only channels not checked in the last
   * LIST_BACKFILL_RECHECK_MS. A change to the poster or backdrop setting
   * forgets every check, so newly enabled images appear on the next list load.
   * @param {Array} channels - Array of channel database records
   */
  backfillChannelImagesInBackground(channels) {
    const { shouldWritePosters, shouldWriteBackdrops } = this.getFolderImageSettings();
    const settingsKey = `${shouldWritePosters}:${shouldWriteBackdrops}`;
    if (settingsKey !== this.listBackfillSettingsKey) {
      this.listBackfillCheckedAt.clear();
      this.listBackfillSettingsKey = settingsKey;
    }

    const now = Date.now();
    const due = channels.filter((channel) => {
      if (!channel.channel_id) return false;
      const checkedAt = this.listBackfillCheckedAt.get(channel.channel_id);
      return checkedAt === undefined || now - checkedAt >= LIST_BACKFILL_RECHECK_MS;
    });
    if (due.length === 0) return;

    // Stamped before the check runs, so overlapping list loads do not repeat it.
    for (const channel of due) {
      this.listBackfillCheckedAt.set(channel.channel_id, now);
    }
    this.backfillChannelImages(due).catch((err) => {
      logger.error({ err }, 'Error during background channel image backfill');
    });
  }

  /**
   * Copy a cached channel image to a target path if the source exists and the
   * target doesn't.
   * @param {string} sourcePath - Cached image path in the image directory
   * @param {string} targetPath - Destination path inside the channel folder
   * @param {string} channelFolderName - For error logging context
   * @returns {Promise<void>}
   */
  async copyChannelImageIfMissing(sourcePath, targetPath, channelFolderName) {
    if (!(await fs.pathExists(sourcePath)) || (await fs.pathExists(targetPath))) {
      return;
    }
    try {
      copySyncWithFallback(sourcePath, targetPath);
    } catch (copyErr) {
      logger.error({ err: copyErr, channelFolderName, targetPath }, 'Error backfilling channel image');
    }
  }
}

module.exports = new ChannelThumbnails();
