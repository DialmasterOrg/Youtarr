import type { LibraryLayout } from '../../../types/tvShows';
import type { MediaServerType } from '../../../types/libraryCheck';
import type {
  ChannelReorganizePreview, ChannelReorganizeTotals, MainFolderReorganizePreview, ReorganizeDestination, ReorganizeFailure, ReorganizeKind,
  ReorganizeLibraryEdit, ReorganizePreview, ReorganizeProblem, ReorganizeProblemKind, ReorganizeProgressMessage, ReorganizeRun,
  ReorganizeScan, ReorganizeTitleShowPlan, TitleShowsReorganizePreview, WatchRestoreProgress,
} from '../../../types/reorganize';
import { SERVER_NAMES, joinNames } from '../../../utils/libraryAttention';
import { folderKey } from '../../../utils/libraryLayouts';
import { LIBRARY_EDIT_CONTROLS, LIBRARY_LIST_MENUS } from '../LibraryCheck/serverMenus';
import { scanFailedLine } from '../LibraryCheck/scanText';

/** The words of a move: the review, its progress and result, and the banner. */

export function countOf(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

const agree = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** "__Name", or "the main folder". */
export function folderLabel(name: string): string {
  return name ? `__${name}` : 'the main folder';
}

export function serverName(serverType: MediaServerType): string {
  return SERVER_NAMES[serverType] ?? serverType;
}

export function moreLine(count: number): string {
  return `and ${count} more`;
}

/* --- Review --- */

const PROBLEM_REASONS: Record<Exclude<ReorganizeProblemKind, 'collision'>, string> = {
  missing: 'Its file is not where Youtarr recorded it.',
  incomplete: 'Youtarr could not find all of its files.',
  unreadable: 'Youtarr could not read its folder.',
  'no-name': 'Youtarr could not work out its file name.',
  'no-date': 'It has no upload or download date to number it by.',
  'unsafe-name': 'Its name would leave the downloads folder.',
};

export function problemReason(kind: ReorganizeProblemKind, detail: string | null): string {
  if (kind === 'collision') return `Another file is already at ${detail ?? 'its new place'}.`;
  return PROBLEM_REASONS[kind];
}

export function problemLine(problem: ReorganizeProblem): string {
  return `${problem.title || problem.youtubeId}: ${problemReason(problem.problem, problem.detail)}`;
}

export function cannotMoveHeading(count: number): string {
  return `${countOf(count, 'video')} cannot move:`;
}

export const MAIN_FOLDER_TITLE = 'Move videos out of the main folder?';

export function dialogTitle(preview: ReorganizePreview): string {
  if (preview.kind === 'mainFolder') return MAIN_FOLDER_TITLE;
  if (preview.kind === 'titleShows') return `Move ${preview.channel.name}'s videos to match its shows?`;
  const { name, from, to } = preview.channel;
  if (from.layout === 'videos' && to.layout === 'tv') return `Move ${name} to TV show?`;
  if (from.layout === 'tv' && to.layout === 'videos') return `Move ${name} back to Videos?`;
  return `Move ${name} to ${folderLabel(to.libraryFolder)}?`;
}

// What a channel move moves: the videos moved one by one and those inside a show folder that moves as it is.
const movingCount = (preview: ChannelReorganizePreview): number => preview.totals.moving + (preview.channel.showFolderMove?.videos ?? 0);

/** A change to a channel's shows in which no video can move: the start still saves the shows. */
export const SAVE_SHOWS_LABEL = 'Save the shows';

/**
 * A main folder move with a TV shows folder always moves: it ends by creating that folder; without one it counts
 * the videos. A change to a channel's shows always runs too: the run is what saves it.
 */
export function applyLabel(preview: ReorganizePreview): string {
  if (preview.kind === 'mainFolder') {
    if (preview.change.tvFolder) return `Move and add ${folderLabel(preview.change.tvFolder)}`;
    // No video moves: the move only switches the settings naming the main folder.
    return preview.totals.videos > 0 ? `Move ${countOf(preview.totals.videos, 'video')}` : `Switch to ${folderLabel(preview.mainFolder.target)}`;
  }
  if (preview.kind === 'titleShows') return preview.totals.moving > 0 ? `Move ${countOf(preview.totals.moving, 'video')}` : SAVE_SHOWS_LABEL;
  if (!preview.needed) return 'Switch';
  return `Move ${countOf(movingCount(preview), 'video')}`;
}

// The channel folder the first move goes into, else the channel's name.
function channelFolderOf(preview: ChannelReorganizePreview): string {
  const to = preview.items.find((item) => item.to)?.to;
  const segments = to ? to.split(/[\\/]/) : [];
  const index = preview.channel.to.libraryFolder ? 1 : 0;
  return segments.length > index + 1 ? segments[index] : preview.channel.name;
}

// The lead counts what moves, the number on the apply button; what is in place or cannot move is said after it.
function channelLead(preview: ChannelReorganizePreview): string {
  const { channel } = preview;
  const n = movingCount(preview);
  const folder = folderLabel(channel.to.libraryFolder);
  if (channel.showFolderMove && channel.show?.from) {
    const { from, folderName } = channel.show;
    const moves = `The show folder ${from.folderName} moves from ${folderLabel(from.libraryFolder)} to ${folder}`;
    // The name can be taken in the destination; the show folder then gets another.
    return folderName === from.folderName
      ? `${moves} as it is. Nothing is renamed.`
      : `${moves} and is named ${folderName} there. No episode file is renamed.`;
  }
  if (channel.to.layout === 'tv') {
    return `${countOf(n, 'downloaded video')} ${agree(n, 'moves', 'move')} to ${folder}/${channel.show?.folderName ?? channel.name}/ and `
      + `${agree(n, 'is renamed as an episode', 'are renamed as episodes')}: a season per upload year, numbered by upload time.`;
  }
  return `${countOf(n, 'downloaded episode')} ${agree(n, 'moves', 'move')} to ${folder}/${channelFolderOf(preview)}/ and `
    + `${agree(n, 'gets its regular file name back', 'get their regular file names back')}. `
    + `${agree(n, 'Its episode number is', 'Their episode numbers are')} kept for later.`;
}

export const NOTHING_TO_MOVE = 'Nothing has to move.';

/** Downloaded videos whose title episode another video holds: they move into the channel's own show. */
export function duplicatesLine(count: number, channelName: string): string {
  return `${countOf(count, 'downloaded video')} ${agree(count, 'holds', 'hold')} an episode number another video already has. `
    + `${agree(count, 'It goes', 'They go')} to ${channelName}'s own show and ${agree(count, 'is listed as a duplicate', 'are listed as duplicates')}.`;
}

const otherFoldersLine = (count: number): string => (count === 1
  ? '1 of them is saved in another folder today and moves too.'
  : `${count} of them are saved in other folders today and move too.`);

const inPlaceLine = (count: number): string => `${count} ${agree(count, 'is', 'are')} already in place.`;

const adoptedLine = (count: number): string => (count === 1
  ? '1 keeps the episode number in its file name.'
  : `${count} keep the episode number in their file name.`);

const audioToTvLine = (count: number): string => (count === 1
  ? '1 MP3 file moves too; TV libraries do not show it.'
  : `${count} MP3 files move too; TV libraries do not show them.`);

const downloadTimeLine = (count: number): string => (count === 1
  ? '1 has no upload time and is numbered by download time.'
  : `${count} have no upload time and are numbered by download time.`);

const uploadDateOnlyLine = (count: number): string => (count === 1
  ? '1 has only an upload day on record and is numbered from it.'
  : `${count} have only an upload day on record and are numbered from it.`);

/**
 * A channel with title shows switching layout: its show episodes among the moves, named after the lead.
 * Only a channel leaving a TV shows folder turns them into regular videos.
 */
function channelShowsLine(preview: ChannelReorganizePreview): string | null {
  const shows = (preview.titleShows ?? []).filter((show) => show.items > 0);
  const n = shows.reduce((sum, show) => sum + show.items, 0);
  if (n === 0) return null;
  const names = shows.map((show) => show.name).join(', ');
  const { from, to } = preview.channel;
  if (to.layout === 'tv') {
    return n === 1
      ? `1 downloaded video goes into this channel's shows (${names}). An episode that already had a number keeps it.`
      : `${n} downloaded videos go into this channel's shows (${names}). Episodes that already had a number keep it.`;
  }
  if (from.layout !== 'tv') return null;
  return `${n} of them ${agree(n, 'is an episode of one', 'are episodes')} of this channel's shows (${names}). `
    + `${agree(n, 'It becomes a regular video', 'They become regular videos')} too. `
    + 'The shows and their episode numbers are kept for when the channel is a TV show again.';
}

// The notes a channel move and a change to a channel's shows share, for the totals they share.
function noteLines(totals: ChannelReorganizeTotals, channelName: string): string[] {
  const { otherFolders, unchanged, adopted, audioToTv, downloadTime, uploadDateOnly = 0, duplicates = 0 } = totals;
  const lines: string[] = [];
  if (otherFolders > 0) lines.push(otherFoldersLine(otherFolders));
  if (unchanged > 0) lines.push(inPlaceLine(unchanged));
  if (adopted > 0) lines.push(adoptedLine(adopted));
  if (audioToTv > 0) lines.push(audioToTvLine(audioToTv));
  if (downloadTime > 0) lines.push(downloadTimeLine(downloadTime));
  if (uploadDateOnly > 0) lines.push(uploadDateOnlyLine(uploadDateOnly));
  if (duplicates > 0) lines.push(duplicatesLine(duplicates, channelName));
  return lines;
}

/** A channel move: where its videos go, then the notes that apply. */
export function channelLines(preview: ChannelReorganizePreview): string[] {
  const lines = [preview.needed ? channelLead(preview) : NOTHING_TO_MOVE];
  const shows = channelShowsLine(preview);
  if (shows) lines.push(shows);
  return [...lines, ...noteLines(preview.totals, preview.channel.name)];
}

// One show of a change to a channel's shows: its own episodes that move (with its folder, or renumbered),
// the videos that join it, and its episodes going back to the channel's own show. A removed show only loses episodes.
function titleShowPlanLines(show: ReorganizeTitleShowPlan, tvFolder: string, channelName: string): string[] {
  const { name, folderName, action, renumbered = 0, arriving = 0, leaving = 0, folderChanged = false } = show;
  const lines: string[] = [];
  const folder = `${tvFolder}/${folderName}/`;
  if (action !== 'remove' && renumbered > 0) {
    lines.push(folderChanged
      ? `${name}'s folder becomes ${folder}; its ${countOf(renumbered, 'downloaded episode')} ${agree(renumbered, 'moves', 'move')} there.`
      : `${countOf(renumbered, 'downloaded episode')} of ${name} ${agree(renumbered, 'gets a new episode number and file name', 'get new episode numbers and file names')}.`);
  }
  if (action !== 'remove' && arriving > 0) {
    lines.push(`${countOf(arriving, 'downloaded video')} ${agree(arriving, 'moves', 'move')} into ${name} (${folder}) and `
      + `${agree(arriving, 'is renamed as its episode', 'are renamed as its episodes')}.`);
  }
  if (leaving > 0) {
    lines.push(`${countOf(leaving, 'downloaded episode')} of ${name} ${agree(leaving, 'goes', 'go')} back to ${channelName}'s own show, `
      + 'numbered by upload time.');
  }
  return lines;
}

// The moves of a show's own lines: a removed show only loses episodes.
const showLineMoves = ({ action, arriving = 0, renumbered = 0, leaving = 0 }: ReorganizeTitleShowPlan): number => (
  action === 'remove' ? leaving : arriving + renumbered + leaving
);

/** Moves into the channel's own show that no show line names. */
export function otherMovesLine(count: number, channelName: string): string {
  return `${countOf(count, 'more downloaded video')} ${agree(count, 'moves', 'move')} into ${channelName}'s own show.`;
}

/**
 * A change to a channel's shows: what moves into and out of each show, the other moves (the button counts every
 * video that is not in place), then the notes that apply.
 */
export function titleShowLines(preview: TitleShowsReorganizePreview): string[] {
  const { totals, shows, channel } = preview;
  const tvFolder = folderLabel(channel.to.libraryFolder);
  const lines = shows.flatMap((show) => titleShowPlanLines(show, tvFolder, channel.name));
  const others = totals.moving - shows.reduce((sum, show) => sum + showLineMoves(show), 0) - totals.duplicates;
  if (others > 0) lines.push(otherMovesLine(others, channel.name));
  return [...lines, ...noteLines(totals, channel.name)];
}

export const MAIN_FOLDER_FIRST_STEP = 'This is a required first step. A TV shows folder cannot sit beside videos saved directly in the '
  + "downloads folder: Jellyfin and Emby leave a library empty when its folder is inside another library's folder.";
/** The main folder move without a TV shows folder. */
export const MAIN_FOLDER_ONLY_INTRO = 'Your videos move out of the downloads folder itself into a Videos folder. '
  + 'It is also the first step before a TV shows folder can be added.';
/** Its steps afterwards: a library on the whole downloads folder keeps showing the Videos folder. */
export const NOTHING_TO_CHANGE_ON_SERVERS = 'Nothing to change on your media servers: a library on your whole downloads folder '
  + 'still shows these videos.';

function settingsLine(channels: number, playlists: number, target: string): string | null {
  const parts = [channels > 0 ? countOf(channels, 'channel') : null, playlists > 0 ? countOf(playlists, 'playlist') : null]
    .filter((part): part is string => Boolean(part));
  if (parts.length === 0) return null;
  const one = channels + playlists === 1;
  return `${parts.join(' and ')} that ${agree(one ? 1 : 2, 'saves', 'save')} to the main folder ${agree(one ? 1 : 2, 'switches', 'switch')} `
    + `to ${folderLabel(target)}.`;
}

/** Channels, playlists or the default folder still name the main folder: a move switches them even with no video to move. */
export function mainFolderNamedBySettings(plan: MainFolderReorganizePreview['mainFolder']): boolean {
  return plan.settings.channels > 0 || plan.settings.playlists > 0 || plan.settings.isDefault;
}

/** The main folder move: why it comes first (or what it is, without a TV shows folder), then what moves where and what Youtarr creates. */
export function mainFolderLines(preview: MainFolderReorganizePreview): string[] {
  const plan = preview.mainFolder;
  const target = folderLabel(plan.target);
  const intoTarget = plan.directories.filter((directory) => folderKey(directory.destination) === folderKey(plan.target));
  const lines = [plan.tvFolder ? MAIN_FOLDER_FIRST_STEP : MAIN_FOLDER_ONLY_INTRO];
  if (!plan.tvFolder && plan.directories.length === 0 && plan.rootFiles === 0) lines.push(NOTHING_TO_MOVE);
  if (intoTarget.length > 0) {
    const n = intoTarget.length;
    const videos = intoTarget.reduce((sum, directory) => sum + directory.videos, 0);
    lines.push(`${countOf(n, 'folder')} (${countOf(videos, 'video')}) ${agree(n, 'moves', 'move')} into ${target}, `
      + `keeping ${agree(n, 'its name', 'their names')}.`);
  }
  lines.push(plan.targetExists
    ? `${target} already exists; folders are merged into it and nothing is overwritten.`
    : `Youtarr creates ${target}.`);
  if (plan.rootFiles > 0) {
    lines.push(`${countOf(plan.rootFiles, 'video')} saved directly in the downloads folder ${agree(plan.rootFiles, 'moves', 'move')} into ${target} too.`);
  }
  if (plan.joins.length > 0) {
    const n = plan.joins.length;
    const joins = plan.joins.map((join) => `${join.channelName ?? 'A channel'} to ${folderLabel(join.destination)} (${join.videos})`).join(', ');
    lines.push(`${n} ${agree(n, "channel's older videos join its own folder", "channels' older videos join their own folders")}: ${joins}.`);
  }
  const settings = settingsLine(plan.settings.channels, plan.settings.playlists, plan.target);
  if (settings) lines.push(settings);
  if (plan.settings.isDefault) lines.push(`The default folder becomes ${target}.`);
  if (plan.tvFolder) lines.push(`When the move is complete, Youtarr creates the TV shows folder ${folderLabel(plan.tvFolder)}.`);
  return lines;
}

export function staysLine(names: string[], more: number): string {
  return `These stay in the main folder: ${names.join(', ')}${more > 0 ? ` ${moreLine(more)}` : ''}`;
}

/**
 * @param serverNames - The servers with a library on the downloads folder itself; [] when the check found
 *   none; null when no check answered or no server is known
 */
export function staysNote(serverNames: string[] | null): string {
  const first = 'Youtarr has no videos in them.';
  if (serverNames && serverNames.length === 0) return first;
  const servers = serverNames ? joinNames(serverNames) : 'your media server';
  return `${first} After you narrow your library they will no longer appear in ${servers}.`;
}

export const PLEX_OWNER_ONLY = "Only the Plex owner's watch state is restored on Plex.";

/** What the move does to watch state on each server. */
export function watchStateLines(preview: ReorganizePreview): string[] {
  const lines = preview.watchState.map((entry) => {
    const server = serverName(entry.serverType);
    if (entry.restores === 'kept') return `${server} keeps watch state through this move.`;
    const n = entry.videos;
    return `${countOf(n, 'watched or in-progress video')} on ${server}: ${server} will show the moved ${agree(n, 'file', 'files')} as new. `
      + `Youtarr restores ${agree(n, 'its', 'their')} watch state after ${server} scans ${agree(n, 'it', 'them')}; this can take a few minutes.`;
  });
  if (preview.kind !== 'mainFolder' && preview.watchState.some((entry) => entry.serverType === 'plex')) lines.push(PLEX_OWNER_ONLY);
  return lines;
}

export const DOWNLOADS_WAIT = 'Downloads wait in the queue until the move finishes.';
export const NO_UNDO = 'There is no automatic undo. Videos that fail to move are listed afterwards with Retry.';
export const STEPS_HEADING = 'Your steps afterwards';
export const STEPS_AFTER_MOVE = 'Do these after the move finishes.';

/* --- Running and result --- */

export function progressLine(kind: ReorganizeKind, done: number, total: number): string {
  return kind === 'mainFolder' ? `Moving folder ${done} of ${total}...` : `Moving ${done} of ${countOf(total, 'video')}...`;
}

export const CLOSE_NOTE = 'You can close this. The move continues, and downloads wait until it finishes.';
export const RUN_STEPS_HEADING = 'Your steps';

export const MAIN_FOLDER_MOVED_TITLE = 'Videos moved out of the main folder';

export function runTitle(run: ReorganizeRun | null): string {
  // A completed run that moved nothing (only switched settings) keeps the plain title.
  if (run?.kind === 'mainFolder' && run.status === 'completed' && run.moved > 0) return MAIN_FOLDER_MOVED_TITLE;
  return run ? `Move of ${run.label}` : 'Move';
}

/** A main folder move counts folders (and videos saved directly in the downloads folder) as folders. */
export function notMovedLine(count: number, kind: ReorganizeKind = 'channel'): string {
  return `${countOf(count, kind === 'mainFolder' ? 'folder' : 'video')} not moved yet`;
}

export function nothingMovedLine(layout: LibraryLayout, folder: string): string {
  return layout === 'tv'
    ? `This channel is set to TV show, but its existing videos are still in ${folderLabel(folder)}. Retry, or switch it back to Videos.`
    : `This channel is set to Videos, but its existing videos are still in ${folderLabel(folder)}. Retry, or switch it back to TV show.`;
}

/** A change to a channel's shows that moved nothing: switching anything back would not help. */
export function titleShowsNothingMovedLine(count: number): string {
  return `The shows are saved, but ${countOf(count, 'video')} ${agree(count, 'is still where it was', 'are still where they were')}. `
    + `Retry to move ${agree(count, 'it', 'them')}.`;
}

/** A completed change to a channel's shows in which no video had to move. */
export const SHOWS_SAVED_NOTHING_MOVED = 'The shows are saved. No video moved.';

const total = (destinations: ReorganizeDestination[], count: 'folders' | 'videos'): number =>
  destinations.reduce((sum, destination) => sum + destination[count], 0);

// A destination that received videos but no complete folder (one failed part way) names no folders.
function destinationLine({ folder, folders, videos }: ReorganizeDestination): string {
  const moved = folders > 0 ? `${countOf(folders, 'folder')} (${countOf(videos, 'video')})` : countOf(videos, 'video');
  return `Youtarr moved ${moved} into ${folderLabel(folder)}.`;
}

/**
 * One line per place the run put things: the target, the other Videos
 * folders by name, then the videos saved directly in the downloads folder.
 * Null when the run has no breakdown, or one that does not add up to its
 * totals (a resumed run's counts include the part before the restart).
 */
function destinationLines(run: ReorganizeRun): string[] | null {
  const { destinations, looseVideos, videos, target = '' } = run.detail;
  if (!Array.isArray(destinations) || !Number.isInteger(looseVideos) || !Number.isInteger(videos)) return null;
  const loose = looseVideos ?? 0;
  if (total(destinations, 'folders') + loose !== run.moved || total(destinations, 'videos') + loose !== videos) return null;
  const isTarget = (destination: ReorganizeDestination) => folderKey(destination.folder) === folderKey(target);
  const lines = destinations
    .filter((destination) => destination.folders > 0 || destination.videos > 0)
    .sort((a, b) => Number(isTarget(b)) - Number(isTarget(a)) || a.folder.localeCompare(b.folder))
    .map(destinationLine);
  if (loose > 0) lines.push(`Youtarr moved ${countOf(loose, 'video')} saved directly in the downloads folder into ${folderLabel(target)}.`);
  return lines;
}

// Without a breakdown to trust: the run's own totals, the video count left out on an older run without one.
function movedOutLine(run: ReorganizeRun): string[] {
  if (run.moved === 0) return [];
  const videos = Number.isInteger(run.detail.videos) ? ` (${countOf(run.detail.videos ?? 0, 'video')})` : '';
  return [`Youtarr moved ${countOf(run.moved, 'folder')}${videos} out of the main folder.`];
}

/** Whether a main folder run was asked to create a TV shows folder (every run from before the move without one was). */
export const tvFolderAsked = (run: ReorganizeRun): boolean => run.detail.tvFolder !== null;

function mainFolderResult(run: ReorganizeRun): string[] {
  if (!tvFolderAsked(run)) {
    const moved = destinationLines(run) ?? movedOutLine(run);
    if (moved.length > 0) return run.failed > 0 ? [...moved, 'Not moved yet:'] : moved;
    return [run.failed > 0 ? `${notMovedLine(run.failed, 'mainFolder')}.` : NOTHING_TO_MOVE];
  }
  const tvFolder = folderLabel(run.detail.tvFolder ?? '');
  const created = !(run.detail.tvFolderCreated === false || (run.status !== 'completed' && run.detail.tvFolderCreated === undefined));
  if (!created && run.failed > 0) {
    return [`${countOf(run.failed, 'folder')} not moved yet, so ${tvFolder} was not created. Retry finishes the move.`];
  }
  const lines = destinationLines(run) ?? movedOutLine(run);
  if (!created) return lines;
  lines.push(`Youtarr created the TV shows folder ${tvFolder}.`);
  return run.failed > 0 ? [...lines, 'Not moved yet:'] : lines;
}

/** The result above the list of what did not move; the last line heads that list when there is one. */
export function resultLines(run: ReorganizeRun): string[] {
  if (run.status === 'running') return [];
  if (run.kind === 'mainFolder') return mainFolderResult(run);
  if (run.status === 'completed' && run.kind === 'titleShows' && run.moved === 0 && run.failed === 0) return [SHOWS_SAVED_NOTHING_MOVED];
  if (run.status === 'completed') return [`Youtarr moved ${countOf(run.moved, 'video')}.`];
  // An older run does not say where the channel moved from and to; between two
  // TV shows folders there is no type to switch back to. A Retry that moved
  // nothing after earlier runs of the move moved videos counts what is left.
  // A refused save of a channel's shows saved nothing and counts no video.
  const { from, to, movedBefore } = run.detail;
  const nothingEverMoved = run.moved === 0 && !((movedBefore ?? 0) > 0);
  if (nothingEverMoved && run.kind === 'titleShows' && run.failed > 0) return [titleShowsNothingMovedLine(run.failed)];
  if (nothingEverMoved && from && to && from.layout !== to.layout) return [nothingMovedLine(to.layout, from.libraryFolder)];
  return run.failed > 0 ? [notMovedLine(run.failed)] : [];
}

export function failureLine(failure: ReorganizeFailure): string {
  return `${failure.title || failure.name || failure.youtubeId || ''}: ${failure.reason}`;
}

export function scanLine(scan: ReorganizeScan): string {
  if (scan.ok) return `Youtarr asked ${serverName(scan.serverType)} to scan.`;
  return scanFailedLine(scan.serverType, scan.error);
}

export function watchRestoreLine(progress: WatchRestoreProgress): string {
  const server = serverName(progress.serverType);
  if (progress.pending <= 0) return `Watch state restored on ${server} (${countOf(progress.held, 'video')}).`;
  const head = `Watch state: ${progress.restored} of ${progress.held} restored on ${server}; `;
  if (progress.unchanged < progress.pending) return `${head}waiting for ${server} to scan the new files.`;
  return progress.pending === 1
    ? `${head}${server} still lists the other 1 at its old place, with its watch state.`
    : `${head}${server} still lists the other ${progress.pending} at their old place, with their watch state.`;
}

// After the edit's first sentence: one folder sits inside the sentence; several are listed after it.
function addFolders(folderCount: number, location: string): { lead: string; tail: string } {
  return folderCount === 1
    ? { lead: 'Add the folder ', tail: `, then remove ${location}.` }
    : { lead: `Add these folders, then remove ${location}:`, tail: '' };
}

/**
 * Narrowing a library on the whole downloads folder: where it is edited (the
 * same menu pieces as overlapEditStep), then the Videos folders to add and
 * the location to remove. One folder's path goes between lead and tail;
 * several follow the lead, one per line.
 */
export function libraryEditLine(
  edit: Pick<ReorganizeLibraryEdit, 'serverType' | 'serverName' | 'libraryName' | 'location'>,
  folderCount: number
): { lead: string; tail: string } {
  const menu = `In ${edit.serverName}: ${LIBRARY_LIST_MENUS[edit.serverType]}, ${edit.libraryName} > ${LIBRARY_EDIT_CONTROLS[edit.serverType]}.`;
  const add = addFolders(folderCount, edit.location);
  return { lead: `${menu} ${add.lead}`, tail: add.tail };
}

/** The same edit when Youtarr cannot see a media server: it does not know whether such a library exists. */
export function genericEditLine(ownBase: string, folderCount: number): { lead: string; tail: string } {
  const location = ownBase || 'your downloads folder';
  const condition = 'If a library on your media server shows your whole downloads folder, edit it';
  return folderCount === 1
    ? { lead: `${condition}: add the folder `, tail: `, then remove ${location}.` }
    : { lead: `${condition}. Add these folders, then remove ${location}:`, tail: '' };
}

export const OWN_PATH_CAVEAT = 'This is the path Youtarr was set up with. The path on your media server may be different.';
/** After the generic edit: Youtarr knows no server to ask to scan. */
export const GENERIC_SCAN_STEP = 'Then scan that library on your media server, so it finds the videos at their new place.';

/* --- Banner --- */

export function bannerMovingLine(message: ReorganizeProgressMessage): string {
  const unit = message.kind === 'mainFolder' ? 'folders' : 'videos';
  return `Moving ${unit}: ${message.moved + message.failed} of ${message.total}`;
}
