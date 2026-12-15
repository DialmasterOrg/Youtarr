/**
 * Title shows as the API sees them. Each change (add, edit, retire, restore,
 * reorder, an episode assignment, using a duplicate's copy, re-checking
 * titles) becomes the channel's full set of drafts plus overrides and goes
 * through titleShowSaver, which saves it or answers REORGANIZE_REQUIRED with
 * the change to review as a move. Only a TV channel can change its shows (the
 * saver refuses any other with NOT_A_TV_CHANNEL); a channel saved to a
 * Videos folder keeps them, resting, and lists them read-only.
 */

const Channel = require('../../models/channel');
const Video = require('../../models/video');
const VideoClassification = require('../../models/videoclassification');
const EpisodeConflict = require('../../models/episodeconflict');
const TvShow = require('../../models/tvshow');
const ChannelVideo = require('../../models/channelvideo');
const videoActivity = require('../download/videoActivity');
const sidecarWriter = require('../sidecarWriter');
const logger = require('../../logger');
const { channelTvFolder, showDirectory } = require('./channelFolders');
const libraryLayouts = require('./libraryLayouts');
const titleShowStore = require('./titleShowStore');
const titleShowSaver = require('./titleShowSaver');
const titleShowQueries = require('./titleShowQueries');
const episodeConflicts = require('./episodeConflicts');
const { summarizePlan } = require('./titlePreview');
const { episodeCode } = require('./episodeNaming');
const { KIND_TITLE_SHOW, CONFLICT_KIND_DUPLICATE, SOURCE, STATUS } = require('./constants');

const ASSIGNMENT_FIELDS = ['showId', 'season', 'episode', 'notAnEpisode', 'automatic'];
const MESSAGES = {
  showNotFound: 'Show not found',
  notRetired: 'That show isn\'t removed.',
  badOrder: 'showIds must list every show of the channel once.',
  noDuplicate: 'No duplicate of this channel with that id',
  noShows: 'This video\'s channel has no shows.',
};

function serviceError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function publicShow(show, counts) {
  return {
    id: show.id,
    name: show.name,
    folderName: show.folderName,
    libraryFolder: show.libraryFolder,
    position: show.position,
    retired: show.retired,
    excludeTerms: show.excludeTerms,
    seasonNames: show.seasonNames,
    poster: show.poster,
    patterns: show.patterns.map((pattern) => ({
      text: pattern.text,
      kind: pattern.kind,
      seasonSource: pattern.seasonSource,
      seasonFixed: pattern.seasonFixed,
      episodeSource: pattern.episodeSource,
      compiledRegex: pattern.compiledRegex,
    })),
    counts: counts || null,
  };
}

function parseDetails(text) {
  try {
    return JSON.parse(text || '{}') || {};
  } catch (err) {
    return {};
  }
}

class TitleShowService {
  async currentDrafts(channelId) {
    return (await titleShowStore.listTitleShows(channelId)).map(titleShowStore.toDraft);
  }

  async refreshedChannel(channel) {
    return (await Channel.findOne({ where: { channel_id: channel.channel_id } })) || channel;
  }

  /**
   * A channel's title shows (retired ones included), conflicts and show-only
   * switch, and whether it is a TV channel (its shows rest while it is not).
   * @param {Object} channel - channels row
   * @returns {Promise<{tvChannel: boolean, libraryFolder: string|null, shows: Array<Object>,
   *   conflicts: Array<Object>, showOnlyDownloads: boolean}>}
   */
  async getChannelShows(channel) {
    const channelId = channel.channel_id;
    const shows = await titleShowStore.listTitleShows(channelId, { includeRetired: true });
    const counts = await titleShowQueries.countsByShow(shows.map((show) => show.id));
    const conflictRows = await episodeConflicts.listForChannel(channelId);
    const ids = [...new Set(conflictRows.flatMap((row) => [row.youtubeId, row.duplicateOf].filter(Boolean)))];
    const videos = await titleShowQueries.describeVideos(channelId, ids);
    const describe = (id) => videos.get(id) || { title: null, downloaded: false, videoId: null };
    const libraryFolder = channelTvFolder(channel);
    return {
      tvChannel: Boolean(libraryFolder),
      libraryFolder: libraryFolder || null,
      shows: shows.map((show) => publicShow(show, counts.get(show.id))),
      conflicts: conflictRows.map((row) => ({
        ...row,
        ...describe(row.youtubeId),
        duplicateOfTitle: row.duplicateOf ? describe(row.duplicateOf).title : null,
        // Never error text: the client shows its own fixed sentence.
        message: null,
      })),
      showOnlyDownloads: Boolean(channel.tv_show_only_downloads),
    };
  }

  async saveAndDescribe(channel, rawShows, rawOverrides) {
    const params = rawOverrides ? { channel, rawShows, rawOverrides } : { channel, rawShows };
    await titleShowSaver.save(params);
    await this.refreshShowMetadata(channel.channel_id);
    return this.getChannelShows(await this.refreshedChannel(channel));
  }

  /**
   * Media servers read a title show's name and season names from its NFO
   * files, and a save that changes them moves no file: rewrite them (a show
   * folder that doesn't exist yet is skipped). Runs after a committed save,
   * so a failure is logged and never fails the request.
   */
  async refreshShowMetadata(channelId) {
    let shows;
    try {
      shows = await TvShow.findAll({ where: { channel_id: channelId, kind: KIND_TITLE_SHOW, retired_at: null } });
    } catch (err) {
      logger.warn({ err, channelId }, 'Could not read the title shows to update their NFO files');
      return;
    }
    for (const show of shows) {
      try {
        await sidecarWriter.writeShowMetadata({ show, showDir: showDirectory(show) });
      } catch (err) {
        logger.warn({ err, showId: show.id }, 'Could not update a title show\'s NFO files');
      }
    }
  }

  async createShow(channel, rawDraft) {
    const drafts = await this.currentDrafts(channel.channel_id);
    // Always a new show: an id would make it a second copy of an existing one.
    const draft = { ...rawDraft };
    delete draft.id;
    return this.saveAndDescribe(channel, [...drafts, draft]);
  }

  async updateShow(channel, showId, rawDraft) {
    const drafts = await this.currentDrafts(channel.channel_id);
    if (!drafts.some((draft) => draft.id === showId)) throw serviceError(MESSAGES.showNotFound, 404);
    return this.saveAndDescribe(channel, drafts.map((draft) => (draft.id === showId ? { ...rawDraft, id: showId } : draft)));
  }

  async retireShow(channel, showId) {
    const drafts = await this.currentDrafts(channel.channel_id);
    if (!drafts.some((draft) => draft.id === showId)) throw serviceError(MESSAGES.showNotFound, 404);
    return this.saveAndDescribe(channel, drafts.filter((draft) => draft.id !== showId));
  }

  async restoreShow(channel, showId) {
    const shows = await titleShowStore.listTitleShows(channel.channel_id, { includeRetired: true });
    const show = shows.find((entry) => entry.id === showId);
    if (!show) throw serviceError(MESSAGES.showNotFound, 404);
    if (!show.retired) throw serviceError(MESSAGES.notRetired, 400);
    const active = shows.filter((entry) => !entry.retired).map(titleShowStore.toDraft);
    // Back to its old place (a removal keeps the retired row's position):
    // the first show that matches a title takes it.
    const stored = show.position;
    const index = Number.isInteger(stored) && stored >= 0 ? Math.min(stored, active.length) : active.length;
    active.splice(index, 0, titleShowStore.toDraft(show));
    return this.saveAndDescribe(channel, active);
  }

  async reorderShows(channel, showIds) {
    const drafts = await this.currentDrafts(channel.channel_id);
    const ids = drafts.map((draft) => draft.id);
    const valid = Array.isArray(showIds) && showIds.length === ids.length
      && new Set(showIds).size === ids.length && showIds.every((id) => ids.includes(id));
    if (!valid) throw serviceError(MESSAGES.badOrder, 400);
    return this.saveAndDescribe(channel, showIds.map((id) => drafts.find((draft) => draft.id === id)));
  }

  /** Classify the channel's titles again with its current shows (after a classification error). */
  async recheck(channel) {
    await titleShowSaver.save({ channel, rawShows: await this.currentDrafts(channel.channel_id) });
    return this.getChannelShows(await this.refreshedChannel(channel));
  }

  async setShowOnly(channel, enabled) {
    titleShowSaver.assertTvChannel(channel);
    await channel.update({ tv_show_only_downloads: enabled });
    return { showOnlyDownloads: enabled };
  }

  /**
   * What a set of draft shows would do, without saving anything.
   * suggestionTitles: also answer the title of every unmatched video (unmatched.titles).
   */
  async preview(channel, { shows, overrides = [], suggestionTitles = false }) {
    const { drafts, plan } = await titleShowSaver.prepare({ channel, rawShows: shows, rawOverrides: overrides });
    const options = { videos: plan.videos, isQueued: (id) => videoActivity.isActive(id) };
    return {
      ...summarizePlan(plan, suggestionTitles ? { ...options, suggestionTitles: true } : options),
      compiled: drafts.map((draft) => ({ key: draft.key, patterns: draft.patterns.map((pattern) => pattern.compiledRegex) })),
    };
  }

  /** "Use this copy instead": the duplicate takes the number its holder has. */
  async useDuplicateCopy(channel, youtubeId) {
    const conflict = await EpisodeConflict.findByPk(youtubeId);
    if (!conflict || conflict.channel_id !== channel.channel_id || conflict.kind !== CONFLICT_KIND_DUPLICATE) {
      throw serviceError(MESSAGES.noDuplicate, 404);
    }
    const { season, episode } = parseDetails(conflict.details);
    return this.saveAndDescribe(channel, await this.currentDrafts(channel.channel_id), [
      { youtubeId, showId: conflict.show_id, season, episode },
    ]);
  }

  async missingEpisodes(channel, showId) {
    const result = await titleShowQueries.missingEpisodes(channel.channel_id, showId);
    if (!result) throw serviceError(MESSAGES.showNotFound, 404);
    return result;
  }

  // The tracked channel a video belongs to, by the owner rule moves use
  // (videoOwner): its classification's channel, else the owner stored on its
  // download, else the channel it was downloaded under when that channel has
  // a row, else a channel that lists it. An older download of an untracked
  // uploader reaches the listers only with a TV shows folder.
  async ownerChannelOf(youtubeId, classification) {
    if (classification && classification.channel_id) {
      return Channel.findOne({ where: { channel_id: classification.channel_id } });
    }
    const download = await Video.findOne({ where: { youtubeId }, attributes: ['channel_id', 'owner_channel_id'] });
    if (download && download.owner_channel_id) {
      return Channel.findOne({ where: { channel_id: download.owner_channel_id } });
    }
    if (download && download.channel_id) {
      const uploader = await Channel.findOne({ where: { channel_id: download.channel_id } });
      if (uploader || !libraryLayouts.hasTvFolders()) return uploader;
    }
    return this.trackedListerOf(youtubeId);
  }

  // The channel that lists the video, when exactly one channel id with a
  // channels row does (an install can hold two rows of one id; the enabled
  // row answers): with two channels, the video is neither's, as for a move
  // (videoOwner.unclaimedRows).
  async trackedListerOf(youtubeId) {
    const listers = await ChannelVideo.findAll({ where: { youtube_id: youtubeId }, attributes: ['channel_id'], raw: true });
    const channelIds = [...new Set(listers.map((row) => row.channel_id).filter(Boolean))];
    if (channelIds.length === 0) return null;
    const tracked = await Channel.findAll({ where: { channel_id: channelIds }, order: [['enabled', 'DESC'], ['id', 'ASC']] });
    return new Set(tracked.map((row) => row.channel_id)).size === 1 ? tracked[0] : null;
  }

  /**
   * A video's episode: its classification and the title shows it can join.
   * Assignable only for a TV channel (subscribed or not) with an active show.
   */
  async getVideoEpisode(youtubeId) {
    const row = await VideoClassification.findByPk(youtubeId);
    const channel = await this.ownerChannelOf(youtubeId, row);
    if (!channel) return { channelId: null, assignable: false, classification: null, shows: [] };
    const shows = await titleShowStore.listTitleShows(channel.channel_id);
    let classification = null;
    // A released row only keeps the video its channel's: it is in no show yet.
    if (row && row.status !== STATUS.RELEASED) {
      const show = await TvShow.findByPk(row.show_id);
      const numbered = row.season !== null && row.episode !== null;
      classification = {
        showId: row.show_id,
        showName: show ? show.name : null,
        kind: show ? show.kind : null,
        status: row.status,
        season: row.season,
        episode: row.episode,
        code: numbered ? episodeCode({ season: row.season, episode: row.episode, dateNumbered: row.source === SOURCE.DATE }) : null,
        source: row.source,
        notAnEpisode: Boolean(row.title_opt_out),
      };
    }
    return {
      channelId: channel.channel_id,
      assignable: Boolean(channelTvFolder(channel)) && shows.length > 0,
      classification,
      shows: shows.map((show) => ({ id: show.id, name: show.name, seasonNames: show.seasonNames })),
    };
  }

  /**
   * Assign a video to a title show episode by hand, mark it "Not an
   * episode", or return it to automatic classification. The saver refuses a
   * channel that is not a TV channel, and "Not an episode" for a video in
   * none of the channel's shows.
   * @param {Object} body - { showId, season, episode } | { notAnEpisode: true } | { automatic: true }
   */
  async assignEpisode(youtubeId, body) {
    const row = await VideoClassification.findByPk(youtubeId);
    const channel = await this.ownerChannelOf(youtubeId, row);
    if (!channel) throw serviceError(MESSAGES.noShows, 400);
    const rawShows = await this.currentDrafts(channel.channel_id);
    if (rawShows.length === 0) throw serviceError(MESSAGES.noShows, 400);
    const override = { youtubeId };
    for (const field of ASSIGNMENT_FIELDS) if (body && body[field] !== undefined) override[field] = body[field];
    await titleShowSaver.save({ channel, rawShows, rawOverrides: [override] });
    return this.getVideoEpisode(youtubeId);
  }
}

module.exports = new TitleShowService();
