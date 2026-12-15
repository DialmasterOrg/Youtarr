const { Op, fn, col, where } = require('sequelize');
const logger = require('../../logger');
const Channel = require('../../models/channel');
const channelMappers = require('./channelMappers');
const channelThumbnails = require('./channelThumbnails');
const channelProvisioning = require('./channelProvisioning');
const tabDownloadStats = require('./tabDownloadStats');
const m3uGenerator = require('../m3uGenerator');
const channelFolders = require('../tvShows/channelFolders');
const channelLayout = require('../tvShows/channelLayout');
const libraryLayouts = require('../tvShows/libraryLayouts');
const titleShowQueries = require('../tvShows/titleShowQueries');
const titleShowStore = require('../tvShows/titleShowStore');
const { LAYOUT_TV, LAYOUT_VIDEOS } = require('../tvShows/constants');
const reorganizeLock = require('../reorganize/reorganizeLock');

const SUB_FOLDER_DEFAULT_KEY = '__default__';
// The largest page size the client offers (ALLOWED_PAGE_SIZES in
// client/src/components/shared/VideoList/pageSizes.ts).
const MAX_CHANNEL_PAGE_SIZE = 128;

/**
 * Drop a sub_folder that matches the channel's current one. Its presence alone
 * makes updateChannelSettings refuse the save while the channel has active
 * downloads, and the Add Channel dialog always sends it.
 */
function withoutUnchangedSubFolder(settings, channel) {
  if (!channel || settings.sub_folder === undefined) return settings;
  const requested = settings.sub_folder ? settings.sub_folder.trim() : null;
  if (requested !== (channel.sub_folder ?? null)) return settings;
  const rest = { ...settings };
  delete rest.sub_folder;
  return rest;
}

/**
 * Refuse an existing channel's add-item settings the way the save would: while
 * a move covers the channel, or when the change needs a move (throws with .status).
 */
async function checkAddSettings(channel, settings) {
  reorganizeLock.assertChannelFree(channel.channel_id);
  const saved = withoutUnchangedSubFolder(settings, channel);
  await channelLayout.checkChannelSettingsChange({
    channel,
    newSubFolder: saved.sub_folder === undefined ? undefined : (saved.sub_folder ? saved.sub_folder.trim() : null),
    newAudioFormat: saved.audio_format,
    subscribing: true,
  });
}

class ChannelCatalog {
  /**
   * Populate missing channel information for all enabled channels.
   * Fetches metadata from YouTube for channels that don't have complete data.
   * @returns {Promise<void>}
   */
  async populateMissingChannelInfo() {
    const channelPromises = await this.readChannels();

    for (let channelObj of channelPromises) {
      const foundChannel = await Channel.findOne({
        where: { url: channelObj.url },
      });

      if (!foundChannel || !foundChannel.uploader) {
        await channelProvisioning.getChannelInfo(channelObj.url);
      }
    }
  }

  /**
   * Normalize channel URLs at startup.
   * This is a lightweight check that only logs potential issues.
   * The actual URL updates happen lazily when channels are accessed.
   * @returns {Promise<void>}
   */
  async normalizeChannelUrls() {
    try {
      logger.info('Checking for channels with potentially stale handle URLs');

      // Find all enabled channels with channel_id and handle URLs
      const channels = await Channel.findAll({
        where: {
          enabled: true,
          channel_id: { [Op.ne]: null }
        },
        attributes: ['id', 'channel_id', 'url', 'title', 'lastFetchedByTab']
      });

      let handleUrlCount = 0;
      for (const channel of channels) {
        // Check if URL looks like a handle URL
        if (channel.url && channel.url.includes('@')) {
          handleUrlCount++;
          // Get the most recent fetch across all tabs
          let mostRecentFetch = null;
          if (channel.lastFetchedByTab) {
            try {
              const lastFetchedByTab = JSON.parse(channel.lastFetchedByTab);
              const timestamps = Object.values(lastFetchedByTab).filter(t => t !== null);
              if (timestamps.length > 0) {
                mostRecentFetch = new Date(Math.max(...timestamps.map(t => new Date(t).getTime())));
              }
            } catch (error) {
              // Ignore parse errors
            }
          }
          const daysSinceUpdate = mostRecentFetch
            ? Math.floor((Date.now() - mostRecentFetch.getTime()) / (1000 * 60 * 60 * 24))
            : 'never';
          logger.info({
            channelTitle: channel.title,
            channelUrl: channel.url,
            lastUpdated: daysSinceUpdate === 'never' ? 'never' : `${daysSinceUpdate} days ago`
          }, 'Channel uses handle URL');
        }
      }

      if (handleUrlCount > 0) {
        logger.info({ handleUrlCount }, 'Found channels with handle URLs - will be updated automatically when accessed');
      } else {
        logger.info('No channels with handle URLs found');
      }
    } catch (error) {
      logger.error({ err: error }, 'Error during channel URL check');
    }
  }

  /**
   * Read all enabled channels from the database.
   * Also backfills poster.jpg files for existing channel folders.
   * @returns {Promise<Array>} - Array of channel objects with url, uploader, channel_id, auto_download_enabled_tabs, available_tabs, sub_folder, and video_quality
   */
  async readChannels() {
    try {
      const channels = await Channel.findAll({
        where: { enabled: true },
      });

      channelThumbnails.backfillChannelImages(channels);

      return channels.map((channel) => channelMappers.mapChannelListEntry(channel));
    } catch (err) {
      logger.error({ err }, 'Error reading channels from database');
      return [];
    }
  }

  /**
   * Retrieve channels in a paginated format with optional filtering/sorting
   * @param {Object} options - Pagination and filtering options
   * @param {number|string} [options.page=1] - Page number (1-indexed)
   * @param {number|string} [options.pageSize=50] - Number of items per page
   * @param {string} [options.searchTerm=''] - Search term for uploader or URL
   * @param {string} [options.sortBy='name'] - Sort field ('name'|'uploader'|'createdAt')
   * @param {string} [options.sortOrder='asc'] - Sort direction ('asc'|'desc')
   * @param {string} [options.layout] - 'tv' or 'videos' to list only channels in that layout; any other value is ignored
   * @returns {Promise<{channels: Array, total: number, page: number, pageSize: number, totalPages: number, subFolders: Array<string>, hasTvFolders: boolean}>}
   *   hasTvFolders comes from the layout cache (no query), so the Channels page needs no folder request of its own
   */
  async getChannelsPaginated({
    page = 1,
    pageSize = 50,
    searchTerm = '',
    sortBy = 'name',
    sortOrder = 'asc',
    subFolder = null,
    layout = null,
  } = {}) {
    const parsedPage = parseInt(page, 10);
    const parsedPageSize = parseInt(pageSize, 10);
    const safePage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const safePageSize = Number.isFinite(parsedPageSize)
      ? Math.min(Math.max(parsedPageSize, 1), MAX_CHANNEL_PAGE_SIZE)
      : 50;
    const offset = (safePage - 1) * safePageSize;

    const whereClause = { enabled: true };
    const normalizedSearch = typeof searchTerm === 'string' ? searchTerm.trim().toLowerCase() : '';
    if (normalizedSearch) {
      const escapedSearch = normalizedSearch.replace(/[\\%_]/g, '\\$&');
      const likeValue = `%${escapedSearch}%`;
      whereClause[Op.or] = [
        where(fn('LOWER', col('uploader')), { [Op.like]: likeValue }),
        where(fn('LOWER', col('url')), { [Op.like]: likeValue }),
      ];
    }

    const normalizedSubFolder = typeof subFolder === 'string' ? subFolder.trim() : '';
    if (normalizedSubFolder) {
      if (normalizedSubFolder === SUB_FOLDER_DEFAULT_KEY) {
        whereClause.sub_folder = {
          [Op.or]: [null, ''],
        };
      } else {
        whereClause.sub_folder = normalizedSubFolder;
      }
    }

    if (layout === LAYOUT_TV || layout === LAYOUT_VIDEOS) {
      const layoutCondition = channelFolders.layoutWhere(layout);
      if (layoutCondition) {
        // A sub_folder or Op.or from the filters above must not be overwritten.
        whereClause[Op.and] = [layoutCondition];
      }
    }

    const sortMap = {
      name: 'uploader',
      uploader: 'uploader',
      createdat: 'createdAt',
    };
    const normalizedSortKey = typeof sortBy === 'string' ? sortBy.toLowerCase() : 'name';
    const sortColumn = sortMap[normalizedSortKey] || 'uploader';
    const direction = typeof sortOrder === 'string' && sortOrder.toLowerCase() === 'desc' ? 'DESC' : 'ASC';

    try {
      const { rows, count } = await Channel.findAndCountAll({
        where: whereClause,
        limit: safePageSize,
        offset,
        // id breaks ties so equal or empty names keep a stable order across pages.
        order: [[sortColumn, direction], ['id', direction]],
      });

      const distinctSubFolders = await Channel.findAll({
        attributes: [[fn('DISTINCT', col('sub_folder')), 'sub_folder']],
        where: { enabled: true },
        raw: true,
      });

      channelThumbnails.backfillChannelImagesInBackground(rows);

      // Stats are decoration: a failed query must not empty the channel list.
      const statsByChannel = await tabDownloadStats.getForChannels(rows).catch((err) => {
        logger.warn({ err }, 'Failed to compute channel download stats');
        return new Map();
      });

      const entries = rows.map((channel) => channelMappers.mapChannelListEntry(channel, statsByChannel.get(channel.channel_id)));

      // The "N shows" chip, decoration as well. Only a TV channel's shows take
      // videos (a channel resting as Videos keeps them unused), and the cached
      // hasActiveShows leaves out the rest, so a page with no TV channel that
      // has a show (any page of an install without a TV shows folder) runs no query.
      const countedIds = new Set(entries
        .filter((entry) => entry.layout === LAYOUT_TV && titleShowStore.hasActiveShows(entry.channel_id))
        .map((entry) => entry.channel_id));
      const titleShowCounts = countedIds.size > 0
        ? await titleShowQueries.countActiveByChannel([...countedIds]).catch((err) => {
          logger.warn({ err }, 'Failed to count channel title shows');
          return new Map();
        })
        : new Map();

      const totalPages = count > 0 ? Math.ceil(count / safePageSize) : 0;
      const normalizedSubFolders = distinctSubFolders
        .map((entry) => entry.sub_folder)
        .map((value) => (value === null || value === '' ? SUB_FOLDER_DEFAULT_KEY : value))
        .filter((value, index, array) => array.indexOf(value) === index)
        .sort((a, b) => {
          if (a === SUB_FOLDER_DEFAULT_KEY) return -1;
          if (b === SUB_FOLDER_DEFAULT_KEY) return 1;
          return a.localeCompare(b);
        });

      return {
        channels: entries.map((entry) => {
          const titleShows = countedIds.has(entry.channel_id) ? titleShowCounts.get(entry.channel_id) : undefined;
          return titleShows ? { ...entry, titleShows } : entry;
        }),
        total: count,
        page: safePage,
        pageSize: safePageSize,
        totalPages,
        subFolders: normalizedSubFolders,
        hasTvFolders: libraryLayouts.hasTvFolders(),
      };
    } catch (err) {
      logger.error({ err }, 'Error retrieving paginated channels');
      return {
        channels: [],
        total: 0,
        page: safePage,
        pageSize: safePageSize,
        totalPages: 0,
        subFolders: [],
        hasTvFolders: false,
      };
    }
  }

  /**
   * Disable channels by URL and delete their generated channel .m3u files.
   * The m3u_enabled flag itself is untouched so the setting survives a
   * later re-enable.
   * @param {Array<string>} urls - Channel URLs to disable
   * @returns {Promise<void>}
   */
  async _disableChannelsByUrl(urls) {
    const disabling = await Channel.findAll({
      where: { url: urls, m3u_enabled: true },
      attributes: ['channel_id'],
    });
    await Channel.update({ enabled: false }, { where: { url: urls } });
    for (const channel of disabling) {
      m3uGenerator.deleteChannelM3UInBackground(channel.channel_id, 'channel-disable');
    }
  }

  /**
   * Update the list of enabled channels in the database.
   * Enables new channels, disables removed ones, and fetches metadata for new additions.
   * @param {Array<string>} channelUrls - Array of channel URLs to enable
   * @returns {Promise<void>}
   */
  async writeChannels(channelUrls) {
    try {
      const desiredUrls = Array.from(
        new Set((channelUrls || []).map((u) => (u || '').trim()).filter(Boolean))
      );

      const existing = await Channel.findAll({ attributes: ['url', 'enabled', 'channel_id'] });
      const existingMap = new Map(existing.map((c) => [c.url, c.enabled]));

      const toEnable = desiredUrls.filter((url) => existingMap.get(url) !== true);

      const desiredSet = new Set(desiredUrls);
      const disabling = existing.filter((c) => c.enabled === true && !desiredSet.has(c.url));
      const toDisable = disabling.map((c) => c.url);

      // Before any write, so a refused list changes nothing.
      this._assertChangesFree(toEnable.length + toDisable.length, disabling.map((c) => c.channel_id));

      for (const url of toEnable) {
        // Pass enableChannel=true when getting channel info for new/disabled channels
        const channelInfo = await channelProvisioning.getChannelInfo(url, false, true);
        // Still update in case it already existed but was disabled
        // Use channel_id to ensure we update the correct channel regardless of URL format
        if (channelInfo && channelInfo.id) {
          await Channel.update({ enabled: true }, { where: { channel_id: channelInfo.id } });
          m3uGenerator.generateChannelM3UInBackground(channelInfo.id, 'channel-enable');
        }
      }

      if (toDisable.length > 0) {
        await this._disableChannelsByUrl(toDisable);
      }
    } catch (err) {
      // A move's refusal reaches the caller; any other failure is only logged.
      if (err && err.code === reorganizeLock.REORGANIZE_RUNNING_CODE) throw err;
      logger.error({ err }, 'Error updating channels in database');
    }
  }

  /**
   * While a move of downloaded files runs, refuse disabling a channel it
   * covers, or any change while it covers everything. A synchronous lock read.
   * @param {number} changeCount - Channels the call would enable or disable
   * @param {string[]} disablingChannelIds - Channels the call would disable
   * @throws {Error} The lock's 409 (status, code REORGANIZE_RUNNING)
   */
  _assertChangesFree(changeCount, disablingChannelIds) {
    if (reorganizeLock.coversEverything() && changeCount > 0) reorganizeLock.assertInactive();
    for (const channelId of disablingChannelIds) reorganizeLock.assertChannelFree(channelId);
  }

  /**
   * _assertChangesFree for a delta, which names its disables by URL only.
   * Reads nothing while no move runs.
   */
  async _assertDeltaFree(toEnable, toDisable) {
    if (!reorganizeLock.isActive()) return;
    const disabling = toDisable.length > 0 && !reorganizeLock.coversEverything()
      ? await Channel.findAll({ where: { url: toDisable }, attributes: ['channel_id'] })
      : [];
    this._assertChangesFree(toEnable.length + toDisable.length, disabling.map((channel) => channel.channel_id));
  }

  /** The channel row an add item names, by URL and then by channel_id; null when neither is stored. */
  async _findAddItemChannel({ url, channel_id }) {
    let foundChannel = null;
    if (url) {
      foundChannel = await Channel.findOne({ where: { url } });
    }
    if (!foundChannel && channel_id) {
      foundChannel = await Channel.findOne({ where: { channel_id } });
    }
    return foundChannel;
  }

  /**
   * Apply incremental channel updates using explicit add/remove lists.
   * Enables new channels and disables removed ones without needing the full list.
   * @param {Object} options
   * @param {Array<string|{url: string, channel_id?: string, settings?: Object}>} [options.enableUrls=[]] - URLs or objects with URL, channel_id, and the settings chosen in the Add Channel dialog
   * @param {Array<string>} [options.disableUrls=[]] - Channel URLs to disable
   * @param {Object} [options.channelSettingsModule] - Validates and applies add-item settings; passed at call time
   *   to keep channelSettingsModule (and its model graph) out of the channel module's require chain
   * @returns {Promise<void>}
   * @throws {Error} code INVALID_CHANNEL_SETTINGS when any add item's settings are invalid; nothing is changed.
   *   A 409 (status, code) while a move covers a channel of the delta, or when an existing channel's settings
   *   need a move; nothing is changed
   */
  async updateChannelsByDelta({ enableUrls = [], disableUrls = [], channelSettingsModule } = {}) {
    // Handle both string URLs and objects with url/channel_id/settings
    const toEnable = (enableUrls || []).map((item) => {
      if (typeof item === 'string') {
        return { url: item.trim(), channel_id: null, settings: undefined };
      }
      return {
        url: (item.url || '').trim(),
        channel_id: item.channel_id || null,
        settings: item.settings
      };
    }).filter(item => item.url);

    // Validate every add item up front so a bad one cannot leave the batch half-saved.
    for (const { settings } of toEnable) {
      if (settings === undefined) continue;
      if (!channelSettingsModule) {
        throw new Error('channelSettingsModule is required to apply channel settings');
      }
      const validation = channelSettingsModule.validateNewChannelSettings(settings);
      if (!validation.valid) {
        const error = new Error(validation.error);
        error.code = 'INVALID_CHANNEL_SETTINGS';
        throw error;
      }
    }

    const toDisable = Array.from(
      new Set((disableUrls || []).map((u) => (u || '').trim()).filter(Boolean))
    );

    // Every refusal is found before the first write, so a refused delta
    // changes nothing.
    await this._assertDeltaFree(toEnable, toDisable);
    const resolved = [];
    for (const item of toEnable) {
      const foundChannel = await this._findAddItemChannel(item);
      if (foundChannel && item.settings) await checkAddSettings(foundChannel, item.settings);
      resolved.push({ ...item, foundChannel });
    }

    try {
      for (const { url, channel_id, settings, foundChannel } of resolved) {
        // If not found, as a last resort fetch from YouTube
        // This should rarely happen - only if channel was somehow deleted or never added
        if (!foundChannel) {
          logger.warn({ url, channel_id }, 'Channel not found in database, fetching from YouTube');
          // Provision disabled so a scheduled download cannot pick the channel
          // up with its defaults before the settings below are applied.
          const channelInfo = await channelProvisioning.getChannelInfo(url, false, false);
          if (channelInfo && channelInfo.id) {
            if (settings) {
              const provisioned = await Channel.findOne({ where: { channel_id: channelInfo.id } });
              await channelSettingsModule.updateChannelSettings(
                channelInfo.id,
                withoutUnchangedSubFolder(settings, provisioned),
                { subscribing: true }
              );
            }
            await Channel.update({ enabled: true }, { where: { channel_id: channelInfo.id } });
            m3uGenerator.generateChannelM3UInBackground(channelInfo.id, 'channel-enable');
          }
        } else {
          // Apply the dialog's settings before enabling, so the channel never
          // runs a scheduled download with the defaults it was created with.
          if (settings) {
            await channelSettingsModule.updateChannelSettings(
              foundChannel.channel_id,
              withoutUnchangedSubFolder(settings, foundChannel),
              { subscribing: true }
            );
          }
          await foundChannel.update({ enabled: true });
          logger.info({ url, channel_id: foundChannel.channel_id }, 'Enabled existing channel');
          m3uGenerator.generateChannelM3UInBackground(foundChannel.channel_id, 'channel-enable');
        }
      }

      if (toDisable.length > 0) {
        await this._disableChannelsByUrl(toDisable);
      }
    } catch (err) {
      logger.error({ err }, 'Error applying channel delta updates');
      throw err;
    }
  }
}

module.exports = new ChannelCatalog();
