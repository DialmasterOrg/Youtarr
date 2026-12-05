import type { MediaServerType } from './libraryCheck';
import type { LibraryLayout } from './tvShows';

/**
 * Moves of downloaded files (POST /api/tv/reorganize[/preview], GET
 * /api/tv/reorganize/runs/:runId): a channel switching between Videos and TV
 * show, or moving everything out of the main folder.
 */

/** A change to review and start as a move. */
export type ReorganizeChange =
  | { kind: 'channel'; channelId: string; layout: LibraryLayout; folder?: string }
  | { kind: 'channel'; channelId: string; subFolder: string | null }
  | { kind: 'mainFolder'; tvFolder: string };

export type ReorganizeKind = ReorganizeChange['kind'];

export type ReorganizeProblemKind = 'missing' | 'collision' | 'no-name' | 'no-date' | 'unsafe-name';

export type ReorganizeFlag = 'adopted' | 'download-time' | 'audio-to-tv' | 'other-folder' | 'resumed';

export interface ReorganizePreviewItem {
  youtubeId: string;
  title: string | null;
  /** Paths relative to the downloads folder */
  from: string | null;
  to: string | null;
  /** The episode code, for a video that becomes an episode */
  episode: string | null;
  flags: ReorganizeFlag[];
}

export interface ReorganizeProblem {
  youtubeId: string;
  title: string | null;
  problem: ReorganizeProblemKind;
  /** The path in the way of a collision, relative to the downloads folder */
  detail: string | null;
}

/** A library folder ('' = the main folder) and its type. */
export interface ReorganizeFolder {
  layout: LibraryLayout;
  libraryFolder: string;
}

export interface ReorganizeShowPlan {
  action: 'keep' | 'move' | 'revive' | 'create';
  id: number | null;
  name: string;
  libraryFolder: string;
  folderName: string;
  /** Where the show folder is now, when it moves */
  from: { libraryFolder: string; folderName: string } | null;
}

export interface ReorganizeChannelPlan {
  channelId: string;
  name: string;
  from: ReorganizeFolder;
  to: ReorganizeFolder;
  show: ReorganizeShowPlan | null;
  /** The show folder moving as it is to another TV shows folder (paths relative to the downloads folder) */
  showFolderMove: { from: string; to: string; videos: number } | null;
}

export interface ChannelReorganizeTotals {
  videos: number;
  toTv: number;
  toVideos: number;
  otherFolders: number;
  adopted: number;
  downloadTime: number;
  audioToTv: number;
  moving: number;
  unchanged: number;
  /** Videos with at least one problem */
  problems: number;
}

export interface MainFolderTotals {
  directories: number;
  videos: number;
}

/** What the main folder move does (planMainFolderMove). */
export interface MainFolderPlan {
  /** The Videos folder everything moves into */
  target: string;
  targetExists: boolean;
  tvFolder: string;
  /** Channels and playlists that save to the main folder; isDefault: the default folder is the main folder */
  settings: { channels: number; playlists: number; isDefault: boolean };
  directories: Array<{
    name: string;
    destination: string;
    channelId: string | null;
    channelName: string | null;
    videos: number;
    merge: boolean;
  }>;
  /** Videos saved directly in the downloads folder */
  rootFiles: number;
  /** Folders that join a channel's own Videos folder instead of the target */
  joins: Array<{ channelName: string | null; destination: string; videos: number }>;
  /** Top-level entries no video is on record in; they stay */
  stays: string[];
  staysMore: number;
  totals: MainFolderTotals;
}

/** Watched or in-progress videos a move would hold, per server. */
export interface ReorganizeWatchState {
  serverType: MediaServerType;
  videos: number;
  users: number;
  /** push: Youtarr restores it after the scan; kept: the server keeps it (Plex in a main folder move) */
  restores: 'push' | 'kept';
}

/** Why a move cannot start now; the message is written for the user. */
export interface ReorganizeBlocker {
  reason: string;
  message: string;
}

interface PreviewBase {
  label: string;
  /** False when nothing has to move: the change is only saved */
  needed: boolean;
  /** The first 200 moves */
  items: ReorganizePreviewItem[];
  itemsMore: number;
  /** The first 200 problems */
  problems: ReorganizeProblem[];
  problemsMore: number;
  watchState: ReorganizeWatchState[];
  blocked: ReorganizeBlocker | null;
}

export interface ChannelReorganizePreview extends PreviewBase {
  kind: 'channel';
  /** The resolved change, to send when starting the move */
  change: { kind: 'channel'; channelId: string; subFolder: string | null };
  channel: ReorganizeChannelPlan;
  totals: ChannelReorganizeTotals;
}

export interface MainFolderReorganizePreview extends PreviewBase {
  kind: 'mainFolder';
  change: { kind: 'mainFolder'; tvFolder: string };
  totals: MainFolderTotals;
  mainFolder: MainFolderPlan;
  /** The Videos folders a library on the whole downloads folder has to show once narrowed (names without __, the target first) */
  videosFolders: string[];
}

/** POST /api/tv/reorganize/preview */
export type ReorganizePreview = ChannelReorganizePreview | MainFolderReorganizePreview;

export type ReorganizeRunStatus = 'running' | 'completed' | 'partial' | 'failed';

/** A video (channel move) or folder or file (main folder move) that did not move; the reason is written for the user. */
export interface ReorganizeFailure {
  youtubeId?: string;
  name?: string;
  title: string | null;
  reason: string;
}

export interface ReorganizeScan {
  serverType: MediaServerType;
  ok: boolean;
  /** Why the scan request failed, in plain words */
  error: string | null;
}

/** How a server saw the downloads folder before a main folder move. */
export interface ReorganizeRecordedServer {
  serverType: MediaServerType;
  name: string;
  downloadsPath: string | null;
  rootLibraries: Array<{ id: string; name: string; type: string; location: string }>;
}

/** A Videos folder a main folder move put things in. */
export interface ReorganizeDestination {
  /** Name without __ */
  folder: string;
  /** Top-level folders of the main folder that arrived there complete */
  folders: number;
  /** Present videos inside top-level folders that arrived there, a failed folder's included */
  videos: number;
}

export interface ReorganizeRunDetail {
  label?: string;
  /** Main folder move: the Videos folder everything moves into, and the TV shows folder it creates */
  target?: string;
  tvFolder?: string;
  /** Main folder move: present videos in the main folder when it started, and how many left it (set at the end) */
  videosAtStart?: number;
  videos?: number;
  /**
   * Main folder move, set at the end: where this run's own part went (the target first), and the present
   * videos saved directly in the downloads folder it moved into the target. Missing on older runs and when
   * the rows could not be read; a resumed run's part before the restart is in neither.
   */
  destinations?: ReorganizeDestination[];
  looseVideos?: number;
  /** Channel move: where the channel saved before the switch and where it saves now (missing on older rows) */
  from?: ReorganizeFolder;
  to?: ReorganizeFolder;
  showFrom?: { libraryFolder: string; folderName: string } | null;
  /** A Retry or a resumed run: what the earlier runs of the move moved (videos, or folders for the main folder) */
  movedBefore?: number;
  servers?: ReorganizeRecordedServer[];
  scans?: ReorganizeScan[];
  tvFolderCreated?: boolean;
  /** Why the TV shows folder was not created after a finished move, written for the user */
  tvFolderError?: string | null;
  stays?: string[];
  failuresOmitted?: number;
  saveRefused?: boolean;
}

/** A run's watch state restores on one server; ended holds are in no count. */
export interface WatchRestoreProgress {
  serverType: MediaServerType;
  held: number;
  restored: number;
  pending: number;
  /** Pending ones the last sync still found at their old place, with their watch state */
  unchanged: number;
}

/** A library edit a finished main folder move asks for. */
export interface ReorganizeLibraryEdit {
  serverType: MediaServerType;
  serverName: string;
  downloadsPath: string | null;
  libraryId: string;
  libraryName: string;
  location: string;
  /** unknown: the server's libraries could not be read */
  state: 'todo' | 'done' | 'unknown';
  /** The folders the narrowed library has to show (names without __, the target first) */
  videosFolders: string[];
}

/** GET /api/tv/reorganize/runs/:runId (the summary's runs carry neither watchState nor libraryEdits) */
export interface ReorganizeRun {
  id: number;
  kind: ReorganizeKind;
  /** A channel's YouTube id; '' for the main folder move */
  scope: string;
  label: string;
  status: ReorganizeRunStatus;
  /** Videos (channel move), or folders and videos saved directly in the downloads folder (main folder move) */
  total: number;
  moved: number;
  failed: number;
  /** Why the run stopped, written for the user */
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** At most 50 */
  failures: ReorganizeFailure[];
  failuresOmitted: number;
  detail: ReorganizeRunDetail;
  watchState?: WatchRestoreProgress[];
  libraryEdits?: ReorganizeLibraryEdit[];
}

/** The reorganizeProgress WebSocket payload, sent at most once a second while a move runs and once at its end. */
export interface ReorganizeProgressMessage {
  runId: number;
  kind: ReorganizeKind;
  scope: string;
  label: string;
  status: ReorganizeRunStatus;
  total: number;
  moved: number;
  failed: number;
}

/** A channel's move state on GET /api/channels/:channelId/tv */
export interface ChannelReorganizeState {
  /** A move covers the channel now */
  running: boolean;
  runId: number | null;
  /** The channel's latest move, when it left videos where they were */
  unmoved: { runId: number; moved: number; failed: number; status: ReorganizeRunStatus } | null;
}
