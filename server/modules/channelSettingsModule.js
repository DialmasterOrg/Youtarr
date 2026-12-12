const fs = require('fs-extra');
const path = require('path');
const Channel = require('../models/channel');
const configModule = require('./configModule');
const plexModule = require('./plexModule');
const { Op } = require('sequelize');
const logger = require('../logger');
const ratingMapper = require('./ratingMapper');

const { MEDIA_TAB_TYPE_MAP, VALID_TAB_TYPES, parseTabCsv } = require('./tabsUtils');
const { parseAdditionalTags } = require('./additionalTags');
const { validateSubFolderName } = require('./filesystem/subfolderValidation');
const subfolderModule = require('./subfolderModule');
const folderChoice = require('./tvShows/folderChoice');
const channelLayout = require('./tvShows/channelLayout');
const channelFolders = require('./tvShows/channelFolders');
const titleShowStore = require('./tvShows/titleShowStore');
const titleShowSaver = require('./tvShows/titleShowSaver');
const ChannelVideo = require('../models/channelvideo');
const VideoClassification = require('../models/videoclassification');
const { isMp3Format } = require('./tvShows/constants');
const m3uGenerator = require('./m3uGenerator');
const reorganizeLock = require('./reorganize/reorganizeLock');
const titleRegex = require('./titleFilterRegex');
const { DOWNLOAD_RESOLUTIONS, AUDIO_FORMATS } = require('./constants/downloadOptions');
const {
  GLOBAL_DEFAULT_SENTINEL,
  buildChannelPath,
  resolveEffectiveSubfolder: fsResolveEffectiveSubfolder,
  resolveChannelFolderName,
  calculateRelocatedPath,
  ensureDir,
  moveWithRetries
} = require('./filesystem');

// Settings the Add Channel dialog can set before a channel is subscribed.
const NEW_CHANNEL_SETTING_KEYS = ['auto_download_enabled_tabs', 'video_quality', 'audio_format', 'sub_folder'];

/**
 * Module for managing channel-level configuration settings
 * Handles subfolder organization and per-channel video quality overrides
 */
class ChannelSettingsModule {
  /**
   * Resolve the effective subfolder for a channel
   * @param {string|null} channelSubFolder - The channel's sub_folder DB value
   * @returns {string|null} - The actual subfolder to use (without __ prefix), or null for root
   */
  resolveEffectiveSubfolder(channelSubFolder) {
    return fsResolveEffectiveSubfolder(channelSubFolder, configModule.getDefaultSubfolder());
  }

  /**
   * Validate subfolder name
   * @param {string} subFolder - Subfolder name to validate
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateSubFolder(subFolder) {
    return validateSubFolderName(subFolder);
  }

  /**
   * Validate video quality setting
   * @param {string} quality - Quality setting to validate
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateVideoQuality(quality) {
    // NULL is valid (use global setting)
    if (quality === null || quality === undefined) {
      return { valid: true };
    }

    if (!DOWNLOAD_RESOLUTIONS.includes(quality)) {
      return { valid: false, error: `Invalid video quality. Valid values: ${DOWNLOAD_RESOLUTIONS.join(', ')}, or null for global setting` };
    }

    return { valid: true };
  }

  /**
   * Validate duration filter settings
   * @param {number|null} minDuration - Minimum duration in seconds
   * @param {number|null} maxDuration - Maximum duration in seconds
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateDurationSettings(minDuration, maxDuration) {
    // Both null is valid (no duration filtering)
    if (minDuration === null && maxDuration === null) {
      return { valid: true };
    }

    // Validate min_duration if set
    if (minDuration !== null && minDuration !== undefined) {
      if (!Number.isInteger(minDuration) || minDuration < 0) {
        return {
          valid: false,
          error: 'Minimum duration must be a non-negative integer (seconds)',
        };
      }
      if (minDuration > 86400) {
        // 24 hours in seconds
        return {
          valid: false,
          error: 'Minimum duration cannot exceed 24 hours (86400 seconds)',
        };
      }
    }

    // Validate max_duration if set
    if (maxDuration !== null && maxDuration !== undefined) {
      if (!Number.isInteger(maxDuration) || maxDuration < 0) {
        return {
          valid: false,
          error: 'Maximum duration must be a non-negative integer (seconds)',
        };
      }
      if (maxDuration > 86400) {
        // 24 hours in seconds
        return {
          valid: false,
          error: 'Maximum duration cannot exceed 24 hours (86400 seconds)',
        };
      }
    }

    // If both are set, min must be less than max
    if (
      minDuration !== null &&
      minDuration !== undefined &&
      maxDuration !== null &&
      maxDuration !== undefined
    ) {
      if (minDuration >= maxDuration) {
        return {
          valid: false,
          error: 'Minimum duration must be less than maximum duration',
        };
      }
    }

    return { valid: true };
  }

  /**
   * Validate title filter regex pattern (Python regex syntax)
   * Uses Python directly to test regex validity - same as yt-dlp
   * @param {string|null} titleFilterRegex - Python regex pattern to validate
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateTitleRegex(titleFilterRegex) {
    // NULL or empty string is valid (no title filtering)
    if (!titleFilterRegex || titleFilterRegex.trim() === '') {
      return { valid: true };
    }

    const trimmed = titleFilterRegex.trim();

    // Check length (reasonable limit for regex patterns)
    if (trimmed.length > 500) {
      return {
        valid: false,
        error: 'Title filter regex must be 500 characters or less',
      };
    }

    return titleRegex.checkSyntax(trimmed);
  }

  /**
   * Validate additionalTags
   * @param {string|null} additionalTags - tags string to validate
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateAdditionalTags(additionalTags) {
    // NULL or empty string is valid
    if (!additionalTags) {
      return { valid: true };
    }

    if (typeof additionalTags !== 'string') {
      return { valid: false, error: 'Additional tags must be a string.' };
    }

    if (additionalTags.trim() === '') {
      return { valid: true };
    }

    // Check for characters that aren't a-z, A-Z, underscore, dash, space, pipe, or some acceptable variant
    if (/[^a-zA-Z0-9_ \p{L}\p{Nd}|-]/u.test(additionalTags)) {
      return {
        valid: false,
        error: 'Additional tags must only contain alphanumeric characters, underscores, dashes, or spaces.'
      };
    }

    const trimmed = additionalTags.trim();

    // Check length
    if (trimmed.length > 1000) {
      return {
        valid: false,
        error: 'Additional tags must be 1000 characters or less',
      };
    }

    // Reject stray | characters (empty or whitespace-only segments)
    if (trimmed.split('|').some((tag) => tag.trim() === '')) {
      return {
        valid: false,
        error: 'Tags cannot be empty or whitespace-only (check for stray | characters)',
      };
    }

    // Reject duplicate tags, compared case-insensitively so 'Gaming|gaming' is rejected too
    const seen = new Set();
    for (const tag of parseAdditionalTags(trimmed)) {
      const lower = tag.toLowerCase();
      if (seen.has(lower)) {
        return {
          valid: false,
          error: `Duplicate tags are not allowed: ${tag}`,
        };
      }
      seen.add(lower);
    }

    return { valid: true };
  }

  /**
   * Validate audio format setting
   * @param {string|null} audioFormat - Audio format setting to validate
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateAudioFormat(audioFormat) {
    // NULL is valid (video only - default)
    if (audioFormat === null || audioFormat === undefined) {
      return { valid: true };
    }

    if (!AUDIO_FORMATS.includes(audioFormat)) {
      return {
        valid: false,
        error: `Invalid audio format. Valid values: ${AUDIO_FORMATS.join(', ')}, or null for video only`,
      };
    }

    return { valid: true };
  }

  /**
   * Validate m3u_enabled setting
   * @param {*} value - m3u_enabled value to validate
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateM3uEnabled(value) {
    if (typeof value !== 'boolean') {
      return { valid: false, error: 'Invalid m3u_enabled: must be a boolean' };
    }
    return { valid: true };
  }

  /**
   * Validate m3u_sort_order setting
   * @param {*} value - m3u_sort_order value to validate
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateM3uSortOrder(value) {
    const validOrders = ['oldest_first', 'newest_first'];
    if (!validOrders.includes(value)) {
      return { valid: false, error: 'Invalid m3u_sort_order. Valid values: oldest_first, newest_first' };
    }
    return { valid: true };
  }

  /**
   * Validate auto_removal_protected setting
   * @param {*} value
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateAutoRemovalProtected(value) {
    if (typeof value !== 'boolean') {
      return { valid: false, error: 'Invalid auto_removal_protected: must be a boolean' };
    }
    return { valid: true };
  }

  /**
   * Validate auto_removal_keep_recent_count setting
   * @param {*} value
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateAutoRemovalKeepRecentCount(value) {
    if (value === null || value === undefined) {
      return { valid: true };
    }
    if (!Number.isInteger(value) || value < 1 || value > 10000) {
      return { valid: false, error: 'auto_removal_keep_recent_count must be an integer between 1 and 10000, or null' };
    }
    return { valid: true };
  }

  /**
   * Validate/normalize a channel default rating.
   * @param {string|null} defaultRating - Default rating to validate
   * @returns {Object} - { valid: boolean, value?: (string|null), error?: string }
   */
  validateDefaultRating(defaultRating) {
    // Delegate to the canonical validator. NR and null both mean "no default".
    return ratingMapper.validateRating(defaultRating);
  }

  /**
   * Validate skip_video_folder setting
   * @param {boolean|null} value - Skip video folder setting to validate
   * @returns {Object} - { valid: boolean, error?: string }
   */
  validateSkipVideoFolder(value) {
    if (value === null || value === undefined || value === true || value === false) {
      return { valid: true };
    }
    return { valid: false, error: 'skip_video_folder must be true, false, or null' };
  }

  /**
   * Validate an auto_download_enabled_tabs value from a user request.
   * @param {any} value - The value provided in the update payload (string CSV of media types)
   * @param {string|null} detectedTabsCsv - The channel's available_tabs (detected)
   * @param {string[]} effectiveHiddenTabs - The hidden tabs that will be in effect after the update
   * @returns {{ valid: boolean, error?: string, normalized?: string }}
   */
  validateAutoDownloadEnabledTabs(value, detectedTabsCsv, effectiveHiddenTabs) {
    if (value === null || value === undefined) {
      return { valid: true };
    }
    if (typeof value !== 'string') {
      return { valid: false, error: 'auto_download_enabled_tabs must be a string' };
    }
    const parts = value
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    if (parts.length === 0) {
      return { valid: true, normalized: '' };
    }
    const validMediaTypes = new Set(Object.values(MEDIA_TAB_TYPE_MAP));
    for (const part of parts) {
      if (!validMediaTypes.has(part)) {
        return {
          valid: false,
          error: `Invalid auto_download_enabled_tabs entry: ${part}. Allowed values: ${Array.from(validMediaTypes).join(', ')}`
        };
      }
    }
    const detectedTabs = parseTabCsv(detectedTabsCsv);
    const hiddenSet = new Set(effectiveHiddenTabs || []);
    const effectiveMediaTypes = new Set(
      detectedTabs
        .filter((tab) => !hiddenSet.has(tab))
        .map((tab) => MEDIA_TAB_TYPE_MAP[tab])
        .filter(Boolean)
    );
    // Drop entries whose tab isn't detected or is hidden instead of rejecting the
    // whole save; this sheds a stale 'video' default riding along on a shorts-only channel.
    const allowed = parts.filter((part) => effectiveMediaTypes.has(part));
    const deduped = Array.from(new Set(allowed));
    return { valid: true, normalized: deduped.join(',') };
  }

  /**
   * Validate the settings a user picks while adding a channel, before the
   * channel is subscribed. Only the add dialog's settings are accepted; the
   * rest stay editable from the channel page after saving.
   * @param {*} settings - Settings object from an /updatechannels add item
   * @returns {{ valid: boolean, error?: string }}
   */
  validateNewChannelSettings(settings) {
    if (settings === undefined) {
      return { valid: true };
    }
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
      return { valid: false, error: 'Channel settings must be an object' };
    }

    const unsupported = Object.keys(settings).find((key) => !NEW_CHANNEL_SETTING_KEYS.includes(key));
    if (unsupported) {
      return { valid: false, error: `Unsupported channel setting: ${unsupported}` };
    }

    const nonString = NEW_CHANNEL_SETTING_KEYS.find(
      (key) => settings[key] != null && typeof settings[key] !== 'string'
    );
    if (nonString) {
      return { valid: false, error: `${nonString} must be a string or null` };
    }

    const allTabsCsv = Object.keys(MEDIA_TAB_TYPE_MAP).join(',');
    const validations = [
      settings.sub_folder !== undefined && this.validateSubFolder(settings.sub_folder),
      settings.video_quality !== undefined && this.validateVideoQuality(settings.video_quality),
      settings.audio_format !== undefined && this.validateAudioFormat(settings.audio_format),
      this.validateAutoDownloadEnabledTabs(settings.auto_download_enabled_tabs, allTabsCsv, []),
    ];
    const failed = validations.find((result) => result && !result.valid);
    if (failed) return { valid: false, error: failed.error };
    const folderProblem = folderChoice.channelFolderProblem(settings.sub_folder);
    if (folderProblem) return { valid: false, error: folderProblem };
    if (channelFolders.channelTvFolder({ sub_folder: settings.sub_folder }) && isMp3Format(settings.audio_format)) {
      return { valid: false, error: channelLayout.MESSAGES.mp3 };
    }
    return { valid: true };
  }

  /**
   * Check if a channel has any active downloads
   * @param {string} channelId - Channel ID to check
   * @returns {Promise<boolean>} - True if downloads are active
   */
  async hasActiveDownloads(channelId) {
    const jobModule = require('./jobModule');
    const jobs = jobModule.getAllJobs();

    // Check if any job is downloading videos for this channel
    for (const job of Object.values(jobs)) {
      if (job.status === 'In Progress' || job.status === 'Pending') {
        // Check JobVideoDownload table for this channel
        const { JobVideoDownload } = require('../models');
        const activeDownloads = await JobVideoDownload.count({
          where: {
            job_id: job.id,
            status: {
              [Op.in]: ['pending', 'in_progress']
            }
          }
        });

        if (activeDownloads > 0) {
          // Need to verify these downloads are for this channel
          // Get channel info from the video IDs
          const Video = require('../models/video');
          const activeVideos = await JobVideoDownload.findAll({
            where: {
              job_id: job.id,
              status: {
                [Op.in]: ['pending', 'in_progress']
              }
            },
            attributes: ['youtube_id']
          });

          for (const videoDownload of activeVideos) {
            const video = await Video.findOne({
              where: { youtubeId: videoDownload.youtube_id },
              attributes: ['channel_id']
            });

            if (video && video.channel_id === channelId) {
              return true;
            }
          }
        }
      }
    }

    return false;
  }

  /**
   * Get count of channels using the default subfolder (sub_folder = ##USE_GLOBAL_DEFAULT##)
   * Used to warn users when changing the global default subfolder
   * @returns {Promise<Object>} - { count: number, channelNames: string[] }
   */
  async getChannelsUsingDefaultSubfolder() {
    const channels = await Channel.findAll({
      attributes: ['uploader'],
      where: {
        sub_folder: GLOBAL_DEFAULT_SENTINEL
      }
    });

    return {
      count: channels.length,
      channelNames: channels.map(ch => ch.uploader).slice(0, 10) // First 10 for display
    };
  }

  /**
   * Get channels that follow the global file-structure setting
   * (skip_video_folder is NULL = inherit). Only enabled channels are counted:
   * disabled channels include hidden auto-created playlist source channels.
   * @returns {Promise<Object>} - { count, channelNames }
   */
  async getChannelsUsingGlobalFileStructure() {
    const channels = await Channel.findAll({
      attributes: ['uploader'],
      where: {
        enabled: true,
        skip_video_folder: null
      }
    });

    return {
      count: channels.length,
      channelNames: channels.map(ch => ch.uploader).slice(0, 10) // First 10 for display
    };
  }

  /**
   * Get all known subfolders (with __ prefix), sourced from the subfolder registry
   * unioned with the in-memory config default and Plex mappings.
   * @returns {Promise<Array<string>>}
   */
  async getAllSubFolders() {
    return subfolderModule.getAll();
  }

  /**
   * Preview how a title filter regex would apply to recent channel videos
   * Uses Python directly to test regex - EXACTLY the same as yt-dlp
   * @param {string} channelId - Channel ID
   * @param {string} regexPattern - Python regex pattern to test
   * @returns {Promise<Object>} - { videos: [...], totalCount, matchCount }
   */
  async previewTitleFilter(channelId, regexPattern) {
    const ChannelVideo = require('../models/channelvideo');

    // Validate the regex pattern first
    const validation = this.validateTitleRegex(regexPattern);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    // Get recent 50 videos for this channel from channelvideos table
    // This table is populated when browsing channel page, before any downloads
    const channelVideos = await ChannelVideo.findAll({
      where: { channel_id: channelId },
      attributes: ['youtube_id', 'title', 'publishedAt'],
      order: [['publishedAt', 'DESC']],
      limit: 50,
    });

    // If no regex pattern provided or empty, all videos match
    if (!regexPattern || regexPattern.trim() === '') {
      const videos = channelVideos.map((cv) => ({
        video_id: cv.youtube_id,
        title: cv.title,
        upload_date: cv.publishedAt,
        matches: true,
      }));
      return {
        videos,
        totalCount: videos.length,
        matchCount: videos.length,
      };
    }

    // Python regex, same engine as yt-dlp's match filter, in one process.
    // A timeout or crash propagates: reporting "0 matches" would misdescribe
    // a pattern that could not be evaluated.
    const titles = channelVideos.map((cv) => cv.title || '');
    const results = await titleRegex.matchTitles(regexPattern.trim(), titles);

    const videos = channelVideos.map((cv, i) => ({
      video_id: cv.youtube_id,
      title: titles[i],
      upload_date: cv.publishedAt,
      matches: results[i],
    }));

    const matchCount = videos.filter((v) => v.matches).length;

    return {
      videos,
      totalCount: videos.length,
      matchCount,
    };
  }

  /**
   * Get channel settings
   * @param {string} channelId - Channel ID
   * @returns {Promise<Object>} - Channel settings
   */
  async getChannelSettings(channelId) {
    const channel = await Channel.findOne({
      where: { channel_id: channelId }
    });

    if (!channel) {
      return null;
    }

    const detectedTabs = parseTabCsv(channel.available_tabs);
    const hiddenTabsSet = new Set(parseTabCsv(channel.hidden_tabs));
    const availableTabs = detectedTabs.filter((tab) => !hiddenTabsSet.has(tab));

    return {
      channel_id: channel.channel_id,
      enabled: Boolean(channel.enabled),
      uploader: channel.uploader,
      sub_folder: channel.sub_folder,
      video_quality: channel.video_quality,
      min_duration: channel.min_duration,
      max_duration: channel.max_duration,
      title_filter_regex: channel.title_filter_regex,
      additional_tags: channel.additional_tags,
      audio_format: channel.audio_format,
      default_rating: channel.default_rating,
      skip_video_folder: channel.skip_video_folder,
      m3u_enabled: Boolean(channel.m3u_enabled),
      m3u_sort_order: channel.m3u_sort_order || 'oldest_first',
      auto_removal_protected: Boolean(channel.auto_removal_protected),
      auto_removal_keep_recent_count: channel.auto_removal_keep_recent_count ?? null,
      auto_download_enabled_tabs: channel.auto_download_enabled_tabs,
      detected_tabs: detectedTabs,
      hidden_tabs: Array.from(hiddenTabsSet),
      available_tabs: availableTabs,
    };
  }

  /**
   * Validate a hidden_tabs array from a user request.
   * @param {any} hiddenTabs - The value provided in the update payload
   * @param {string|null} detectedTabsCsv - The channel's current available_tabs (detected)
   * @returns {{ valid: boolean, error?: string, normalized?: string[] }}
   */
  validateHiddenTabs(hiddenTabs, detectedTabsCsv) {
    if (hiddenTabs === null || hiddenTabs === undefined) {
      return { valid: true, normalized: [] };
    }
    if (!Array.isArray(hiddenTabs)) {
      return { valid: false, error: 'Invalid hidden_tabs: must be an array of tab types' };
    }

    const normalized = [];
    for (const entry of hiddenTabs) {
      if (typeof entry !== 'string' || !VALID_TAB_TYPES.has(entry)) {
        return {
          valid: false,
          error: `Invalid hidden_tabs entry: ${entry}. Allowed values: videos, shorts, streams`
        };
      }
      if (!normalized.includes(entry)) {
        normalized.push(entry);
      }
    }

    const detected = parseTabCsv(detectedTabsCsv);
    if (detected.length > 0) {
      const remaining = detected.filter((tab) => !normalized.includes(tab));
      if (remaining.length === 0) {
        return {
          valid: false,
          error: 'At least one tab must remain visible'
        };
      }
    }

    return { valid: true, normalized };
  }

  /**
   * Update channel settings
   * @param {string} channelId - Channel ID
   * @param {Object} settings - Settings to update { sub_folder?, video_quality? }
   * @param {Object} [options]
   * @param {() => boolean} [options.isDownloadRunning] - Refuses switching between Videos and TV show while true
   * @param {boolean} [options.reorganizing] - The move of the channel's files saves this; skips the move checks
   * @param {boolean} [options.subscribing] - Saved while subscribing, where no move can be reviewed
   * @returns {Promise<Object>} - Updated settings and move result
   */
  async updateChannelSettings(channelId, settings, options = {}) {
    if (!options.reorganizing) reorganizeLock.assertChannelFree(channelId);
    const channel = await Channel.findOne({
      where: { channel_id: channelId }
    });

    if (!channel) {
      throw new Error('Channel not found');
    }

    // Check for active downloads
    if (settings.sub_folder !== undefined) {
      const hasActive = await this.hasActiveDownloads(channelId);
      if (hasActive) {
        throw Object.assign(
          new Error('Cannot change subfolder while downloads are in progress for this channel'),
          { status: 409 }
        );
      }
    }

    // Validate subfolder if provided
    if (settings.sub_folder !== undefined) {
      const validation = this.validateSubFolder(settings.sub_folder);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
      const folderProblem = folderChoice.channelFolderProblem(settings.sub_folder);
      if (folderProblem) {
        throw Object.assign(new Error(folderProblem), { status: 400 });
      }
    }

    // Validate video quality if provided
    if (settings.video_quality !== undefined) {
      const validation = this.validateVideoQuality(settings.video_quality);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
    }

    // Validate duration settings if provided
    if (
      settings.min_duration !== undefined ||
      settings.max_duration !== undefined
    ) {
      const minDuration =
        settings.min_duration !== undefined
          ? settings.min_duration
          : channel.min_duration;
      const maxDuration =
        settings.max_duration !== undefined
          ? settings.max_duration
          : channel.max_duration;
      const validation = this.validateDurationSettings(
        minDuration,
        maxDuration
      );
      if (!validation.valid) {
        throw new Error(validation.error);
      }
    }

    // Validate title filter regex if provided
    if (settings.title_filter_regex !== undefined) {
      const validation = this.validateTitleRegex(settings.title_filter_regex);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
    }

    // Validate additional tags if provided
    if (settings.additional_tags !== undefined) {
      const validation = this.validateAdditionalTags(settings.additional_tags);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
    }

    // Validate audio format if provided
    if (settings.audio_format !== undefined) {
      const validation = this.validateAudioFormat(settings.audio_format);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
    }

    // Validate default rating if provided. Capture the normalized value so the
    // write below persists null (not the literal 'NR') when NR is supplied.
    let normalizedDefaultRating;
    if (settings.default_rating !== undefined) {
      const validation = this.validateDefaultRating(settings.default_rating);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
      normalizedDefaultRating = validation.value;
    }

    // Validate skip_video_folder if provided
    if (settings.skip_video_folder !== undefined) {
      const validation = this.validateSkipVideoFolder(settings.skip_video_folder);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
    }

    if (settings.m3u_enabled !== undefined) {
      const validation = this.validateM3uEnabled(settings.m3u_enabled);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
    }
    if (settings.m3u_sort_order !== undefined) {
      const validation = this.validateM3uSortOrder(settings.m3u_sort_order);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
    }

    if (settings.auto_removal_protected !== undefined) {
      const validation = this.validateAutoRemovalProtected(settings.auto_removal_protected);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
    }
    if (settings.auto_removal_keep_recent_count !== undefined) {
      const validation = this.validateAutoRemovalKeepRecentCount(settings.auto_removal_keep_recent_count);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
    }

    // Full protection and a keep-recent count are mutually exclusive: the
    // count is meaningless while every video is protected.
    const effectiveAutoRemovalProtected = settings.auto_removal_protected !== undefined
      ? settings.auto_removal_protected
      : Boolean(channel.auto_removal_protected);
    if (
      effectiveAutoRemovalProtected &&
      settings.auto_removal_keep_recent_count !== undefined &&
      settings.auto_removal_keep_recent_count !== null
    ) {
      throw new Error('auto_removal_keep_recent_count cannot be set while the channel is protected from auto-removal');
    }

    // Validate hidden_tabs if provided
    let normalizedHiddenTabs = null;
    if (settings.hidden_tabs !== undefined) {
      const validation = this.validateHiddenTabs(settings.hidden_tabs, channel.available_tabs);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
      normalizedHiddenTabs = validation.normalized;
    }

    // Validate auto_download_enabled_tabs if provided. Use the post-update hidden
    // tabs so the validator only accepts media types whose tab will be visible.
    let normalizedAutoDownloadTabs = null;
    if (settings.auto_download_enabled_tabs !== undefined) {
      const effectiveHiddenTabs = normalizedHiddenTabs !== null
        ? normalizedHiddenTabs
        : parseTabCsv(channel.hidden_tabs);
      const validation = this.validateAutoDownloadEnabledTabs(
        settings.auto_download_enabled_tabs,
        channel.available_tabs,
        effectiveHiddenTabs
      );
      if (!validation.valid) {
        throw new Error(validation.error);
      }
      normalizedAutoDownloadTabs = validation.normalized;
    }

    // Store old subfolder for potential move
    const oldSubFolder = channel.sub_folder;
    const oldM3uEnabled = Boolean(channel.m3u_enabled);
    const oldM3uSortOrder = channel.m3u_sort_order;
    const oldAudioFormat = channel.audio_format;
    const newSubFolder = settings.sub_folder !== undefined ?
      (settings.sub_folder ? settings.sub_folder.trim() : null) :
      oldSubFolder;

    // Check if subfolder changed
    const subFolderChanged = settings.sub_folder !== undefined && oldSubFolder !== newSubFolder;

    // TV layout: refuse an MP3 TV channel, and a switch between Videos and TV
    // while a download runs or, for a channel with downloads, without the move
    // (throws with .status)
    const layoutChange = await channelLayout.checkChannelSettingsChange({
      channel,
      newSubFolder: settings.sub_folder !== undefined ? newSubFolder : undefined,
      newAudioFormat: settings.audio_format,
      isDownloadRunning: options.isDownloadRunning,
      reorganizing: options.reorganizing,
      subscribing: options.subscribing,
    });

    // Prepare update payload
    const updateData = {};
    if (settings.sub_folder !== undefined) {
      updateData.sub_folder = newSubFolder;
    }
    if (settings.video_quality !== undefined) {
      updateData.video_quality = settings.video_quality;
    }
    if (settings.min_duration !== undefined) {
      updateData.min_duration = settings.min_duration;
    }
    if (settings.max_duration !== undefined) {
      updateData.max_duration = settings.max_duration;
    }
    if (settings.title_filter_regex !== undefined) {
      updateData.title_filter_regex = settings.title_filter_regex
        ? settings.title_filter_regex.trim()
        : null;
    }
    if (settings.additional_tags !== undefined) {
      const trimmedTags = typeof settings.additional_tags === 'string' ? settings.additional_tags.trim() : '';
      updateData.additional_tags = trimmedTags || null;
    }
    if (settings.default_rating !== undefined) {
      updateData.default_rating = normalizedDefaultRating;
    }
    if (settings.audio_format !== undefined) {
      updateData.audio_format = settings.audio_format;
    }
    if (settings.skip_video_folder !== undefined) {
      updateData.skip_video_folder = settings.skip_video_folder;
    }
    if (settings.m3u_enabled !== undefined) {
      updateData.m3u_enabled = settings.m3u_enabled;
    }
    if (settings.m3u_sort_order !== undefined) {
      updateData.m3u_sort_order = settings.m3u_sort_order;
    }
    if (settings.auto_removal_protected !== undefined) {
      updateData.auto_removal_protected = settings.auto_removal_protected;
    }
    if (settings.auto_removal_keep_recent_count !== undefined) {
      updateData.auto_removal_keep_recent_count = settings.auto_removal_keep_recent_count;
    }
    // Conflicting payloads were rejected above, so this only clears a stored count.
    if (settings.auto_removal_protected === true) {
      updateData.auto_removal_keep_recent_count = null;
    }
    if (normalizedAutoDownloadTabs !== null) {
      updateData.auto_download_enabled_tabs = normalizedAutoDownloadTabs;
    }
    if (normalizedHiddenTabs !== null) {
      updateData.hidden_tabs = normalizedHiddenTabs.length > 0
        ? normalizedHiddenTabs.join(',')
        : null;

      // When a tab is hidden, strip its corresponding media type from
      // auto_download_enabled_tabs so we don't auto-download something the
      // user has hidden from view. Skip when the user already sent a validated
      // auto_download value (which is guaranteed not to include hidden tabs).
      if (normalizedAutoDownloadTabs === null) {
        const hiddenMediaTypes = new Set(
          normalizedHiddenTabs
            .map((tabType) => MEDIA_TAB_TYPE_MAP[tabType])
            .filter(Boolean)
        );
        const currentAuto = parseTabCsv(channel.auto_download_enabled_tabs);
        const filteredAuto = currentAuto.filter((mt) => !hiddenMediaTypes.has(mt));
        if (filteredAuto.length !== currentAuto.length) {
          updateData.auto_download_enabled_tabs = filteredAuto.join(',');
        }
      }
    }

    // Update database FIRST to ensure changes are persisted before slow file operations
    // This prevents issues where HTTP requests timeout during file operations
    let updatedChannel = channel;
    if (Object.keys(updateData).length > 0) {
      try {
        updatedChannel = await channel.update(updateData);
        logger.info({ updateData }, 'Updated channel settings in database');
      } catch (updateError) {
        logger.error({ err: updateError.message }, 'Error updating channel settings in database');
        throw updateError;
      }
    }

    // Move the channel folder if subfolder changed
    // If this fails, we'll roll back the database change
    // A change involving a TV folder moves no files here: a channel with
    // downloads is saved only by the move of its files, which moves them.
    // The channel's show is created or pointed at the new folder instead.
    let moveResult = null;
    if (subFolderChanged && !layoutChange.involvesTv) {
      try {
        moveResult = await this.moveChannelFolder(updatedChannel, oldSubFolder, newSubFolder);
      } catch (moveError) {
        // Roll back database change if folder move fails
        logger.error({ err: moveError.message }, 'Error moving channel folder, rolling back database change');
        try {
          await updatedChannel.update({ sub_folder: oldSubFolder });
          logger.info('Successfully rolled back database change');
        } catch (rollbackError) {
          logger.error({ err: rollbackError.message }, 'Error rolling back database change after folder move failure');
          // Database is now inconsistent - log critical error
          logger.error('CRITICAL: Database sub_folder is out of sync with filesystem!');
        }
        throw moveError;
      }
    }

    // Keep the subfolder registry in sync so a newly-assigned folder appears in
    // every picker even if it was never created through the registry API.
    // register() ignores null/empty/sentinels and never throws.
    if (subFolderChanged && newSubFolder) {
      await subfolderModule.register(newSubFolder);
    }

    // A show left at the old location would keep receiving episodes (its stored
    // location wins), so a failed show update rolls the folder change back.
    if (subFolderChanged && layoutChange.involvesTv) {
      try {
        await channelLayout.applyChannelFolderChange({
          channel: updatedChannel, previousSubFolder: oldSubFolder, change: layoutChange,
        });
      } catch (showError) {
        logger.error({ err: showError, channelId }, 'Could not update the channel\'s TV show; rolling back the folder change');
        try {
          await updatedChannel.update({ sub_folder: oldSubFolder });
        } catch (rollbackError) {
          logger.error({ err: rollbackError, channelId }, 'Could not roll back the folder change after a TV show update failure');
        }
        throw showError;
      }
    }

    // A move classifies after its own folder save (the runner); a direct switch does it here.
    if (subFolderChanged && layoutChange.folderChanged && layoutChange.newTvFolder !== null && !options.reorganizing) {
      await this.classifyFoundWhileResting(updatedChannel);
    }

    // Keep the channel .m3u in sync without ever failing the save. Audio format
    // changes the mp3-vs-video entry preference, so it regenerates too. Compare
    // values, not payload presence: the dialog always sends every field.
    // A TV channel gets no .m3u: media servers ignore it in a Shows library.
    const m3uNowEnabled = Boolean(updatedChannel.m3u_enabled);
    const m3uAffected = m3uNowEnabled !== oldM3uEnabled ||
      updatedChannel.m3u_sort_order !== oldM3uSortOrder ||
      updatedChannel.audio_format !== oldAudioFormat;
    if (oldM3uEnabled && !m3uNowEnabled) {
      m3uGenerator.deleteChannelM3UInBackground(updatedChannel.channel_id, 'settings-update');
    } else if (m3uNowEnabled && (m3uAffected || subFolderChanged)) {
      if (layoutChange.newTvFolder !== null) {
        m3uGenerator.deleteChannelM3UInBackground(updatedChannel.channel_id, 'settings-update');
      } else {
        m3uGenerator.generateChannelM3UInBackground(updatedChannel.channel_id, 'settings-update');
      }
    }

    const detectedTabsAfter = parseTabCsv(updatedChannel.available_tabs);
    const hiddenTabsAfter = parseTabCsv(updatedChannel.hidden_tabs);
    const hiddenSetAfter = new Set(hiddenTabsAfter);
    const availableTabsAfter = detectedTabsAfter.filter((tab) => !hiddenSetAfter.has(tab));

    return {
      settings: {
        channel_id: updatedChannel.channel_id,
        uploader: updatedChannel.uploader,
        sub_folder: updatedChannel.sub_folder,
        video_quality: updatedChannel.video_quality,
        min_duration: updatedChannel.min_duration,
        max_duration: updatedChannel.max_duration,
        title_filter_regex: updatedChannel.title_filter_regex,
        additional_tags: updatedChannel.additional_tags,
        audio_format: updatedChannel.audio_format,
        default_rating: updatedChannel.default_rating,
        skip_video_folder: updatedChannel.skip_video_folder,
        m3u_enabled: Boolean(updatedChannel.m3u_enabled),
        m3u_sort_order: updatedChannel.m3u_sort_order || 'oldest_first',
        auto_removal_protected: Boolean(updatedChannel.auto_removal_protected),
        auto_removal_keep_recent_count: updatedChannel.auto_removal_keep_recent_count ?? null,
        auto_download_enabled_tabs: updatedChannel.auto_download_enabled_tabs,
        detected_tabs: detectedTabsAfter,
        hidden_tabs: hiddenTabsAfter,
        available_tabs: availableTabsAfter,
      },
      folderMoved: subFolderChanged,
      moveResult
    };
  }

  /**
   * A channel just saved into a TV shows folder classifies the listed videos
   * that have no classification row yet: a listing refresh classifies nothing
   * while a channel rests as Videos. classifyNew leaves out any video whose
   * file would have to move. Best effort: the switch is already saved.
   * @param {Object} channel - channels row as saved
   */
  async classifyFoundWhileResting(channel) {
    const channelId = channel.channel_id;
    if (!titleShowStore.hasActiveShows(channelId)) return;
    try {
      const listed = await ChannelVideo.findAll({ where: { channel_id: channelId }, attributes: ['youtube_id'], raw: true });
      const classified = new Set((await VideoClassification.findAll({
        where: { channel_id: channelId }, attributes: ['youtube_id'], raw: true,
      })).map((row) => row.youtube_id));
      const youtubeIds = listed.map((row) => row.youtube_id).filter((youtubeId) => !classified.has(youtubeId));
      await titleShowSaver.classifyNew({ channel, youtubeIds });
    } catch (err) {
      logger.warn({ err, channelId }, 'Could not classify the channel\'s videos for its title shows after switching it to TV show');
    }
  }

  /**
   * Move a channel's folder to a new subfolder location
   * @param {Object} channel - Channel database record (with updated sub_folder)
   * @param {string|null} oldSubFolder - Previous subfolder (raw database value, may include ##USE_GLOBAL_DEFAULT## sentinel)
   * @param {string|null} newSubFolder - New subfolder (raw database value, may include ##USE_GLOBAL_DEFAULT## sentinel)
   * @returns {Promise<Object>} - Result of move operation
   */
  async moveChannelFolder(channel, oldSubFolder, newSubFolder) {
    const baseDir = configModule.directoryPath;
    const channelName = resolveChannelFolderName(channel);

    // Resolve effective subfolders (handles ##USE_GLOBAL_DEFAULT## sentinel -> global default, null -> root)
    const effectiveOldSubFolder = this.resolveEffectiveSubfolder(oldSubFolder);
    const effectiveNewSubFolder = this.resolveEffectiveSubfolder(newSubFolder);

    // Calculate old and new paths using centralized path builder
    const oldPath = buildChannelPath(baseDir, effectiveOldSubFolder, channelName);
    const newPath = buildChannelPath(baseDir, effectiveNewSubFolder, channelName);

    logger.info(`Moving channel folder from ${oldPath} to ${newPath}`);

    // If paths are the same, no move needed
    if (oldPath === newPath) {
      logger.info({ oldPath, newPath }, 'Source and destination paths are the same, no move needed');
      return {
        success: true,
        message: 'No move needed - source and destination are the same',
        oldPath,
        newPath
      };
    }

    // Check if old folder exists
    if (!fs.existsSync(oldPath)) {
      logger.warn({ oldPath }, 'Old channel folder does not exist');
      return {
        success: true,
        message: 'No existing folder to move',
        oldPath,
        newPath
      };
    }

    // Check if new path already exists
    if (fs.existsSync(newPath)) {
      throw new Error(`Destination folder already exists: ${newPath}`);
    }

    try {
      // Ensure parent directory exists
      const newParentDir = path.dirname(newPath);
      await ensureDir(newParentDir);

      // Move the folder with retries for resilience
      await moveWithRetries(oldPath, newPath);

      logger.info({ newPath }, 'Successfully moved channel folder');

      // Update all video file paths in the database
      await this.updateVideoFilePaths(channel.channel_id, oldPath, newPath);

      // Trigger Plex library refresh asynchronously (non-blocking)
      // Don't await this to prevent timeout issues from blocking the operation
      setImmediate(async () => {
        try {
          await plexModule.refreshLibrariesForSubfolders([effectiveOldSubFolder, effectiveNewSubFolder]);
          logger.info(
            { oldSubfolder: effectiveOldSubFolder, newSubfolder: effectiveNewSubFolder },
            'Plex library refresh completed after folder move (source and destination libraries notified)'
          );
        } catch (plexError) {
          // Defensive: refreshLibrary currently swallows errors internally
          logger.error({ err: plexError }, 'Could not refresh Plex library');
        }
      });
      logger.info('Plex library refresh initiated asynchronously');

      return {
        success: true,
        message: 'Channel folder moved successfully',
        oldPath,
        newPath
      };
    } catch (error) {
      logger.error({ err: error }, 'Error moving channel folder');
      throw new Error(`Failed to move channel folder: ${error.message}`);
    }
  }

  /**
   * Update file paths in Videos table after moving a channel folder
   * @param {string} channelId - Channel ID
   * @param {string} oldBasePath - Old base path
   * @param {string} newBasePath - New base path
   * @returns {Promise<number>} - Number of videos updated
   */
  async updateVideoFilePaths(channelId, oldBasePath, newBasePath) {
    const Video = require('../models/video');

    logger.info({ channelId, oldBasePath, newBasePath }, 'Updating video file paths for channel');

    try {
      const videos = await Video.findAll({
        where: {
          channel_id: channelId,
          [Op.or]: [
            { filePath: { [Op.ne]: null } },
            { audioFilePath: { [Op.ne]: null } }
          ]
        }
      });

      logger.info({ count: videos.length }, 'Found videos to update');

      let updateCount = 0;
      for (const video of videos) {
        const update = {};
        if (video.filePath) {
          const relocated = calculateRelocatedPath(oldBasePath, newBasePath, video.filePath);
          if (relocated) {
            update.filePath = relocated;
          }
        }
        if (video.audioFilePath) {
          const relocated = calculateRelocatedPath(oldBasePath, newBasePath, video.audioFilePath);
          if (relocated) {
            update.audioFilePath = relocated;
          }
        }
        if (Object.keys(update).length === 0) {
          continue;
        }

        await video.update(update);
        logger.info({ videoId: video.id, update }, 'Updated video file paths');
        updateCount++;
      }

      logger.info({ count: updateCount }, 'Updated video file paths');
      return updateCount;
    } catch (error) {
      logger.error({ err: error.message }, 'Error updating video file paths');
      throw error;
    }
  }
}

module.exports = new ChannelSettingsModule();
