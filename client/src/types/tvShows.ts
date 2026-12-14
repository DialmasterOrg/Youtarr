import type { PlexSubfolderMapping } from '../components/Configuration/sections/PlexSubfolderMappings';
import type { ChannelReorganizeState } from './reorganize';

export type LibraryLayout = 'videos' | 'tv';

export type LibraryFolderInclude = 'usage' | 'files';
export type DeleteBlockerCode = 'channels' | 'playlists' | 'default' | 'newChannels' | 'files' | 'main';
export interface DeleteBlocker {
  code: DeleteBlockerCode;
  count?: number;
}
export type PlexMappingChoice = 'library' | 'default' | 'none';
/** The Plex library a folder's downloads refresh: a library, the default by choice, or no setting. */
export interface FolderPlexMapping {
  choice: PlexMappingChoice;
  libraryId: string | null;
}

/** A library folder from GET /api/library-folders. */
export interface LibraryFolder {
  /** '' for the main downloads folder, else the subfolder name without __ */
  name: string;
  layout: LibraryLayout;
  /** The default subfolder (the main folder when no default subfolder is set) */
  isDefault: boolean;
  hasFiles: boolean;
  /** Subscribed channels that download to this folder */
  channels: number;
  /** include=usage: subscribed channels whose own setting names this folder */
  channelsChosen?: number;
  /** include=usage: subscribed channels following the default folder into it (default folder only) */
  channelsFollowing?: number;
  /** include=usage: followed playlists that download here by default */
  playlists?: number;
  plexMapping?: FolderPlexMapping;
  /** include=usage: every reason delete is refused, in guard order */
  deleteBlockers?: DeleteBlocker[];
  deletable?: boolean;
  /** include=files: downloaded videos whose file sits in this folder */
  fileCount?: number;
  /** Main folder only: something still uses it (channels or playlists naming it, the default folder, downloads); missing from older servers */
  inUse?: boolean;
}

export interface LibraryFoldersResponse {
  folders: LibraryFolder[];
}

export interface LibraryFolderExample {
  channelName: string;
  title: string;
  youtubeId: string;
  /** The media file's path inside the folder, with / separators */
  relativePath: string;
  episode: EpisodeInfo | null;
}

export interface NamedChannel {
  channelId: string;
  name: string;
}

export interface NamedPlaylist {
  playlistId: string;
  name: string;
}

/** A first-level folder of the videos on record in a folder (a channel folder or a show folder). */
export interface FilesBlockerItem {
  name: string;
  videoCount: number;
  channelId: string | null;
  channelName: string | null;
  subscribed: boolean | null;
}

/** At most 20 items are named; `more` counts the rest. */
export type FolderDeletionBlocker =
  | { code: 'channels'; count: number; items: NamedChannel[]; more: number }
  | { code: 'playlists'; count: number; items: NamedPlaylist[]; more: number }
  | { code: 'default' }
  /** The TV shows folder new channels start in (newChannelTvFolder) */
  | { code: 'newChannels' }
  | { code: 'files'; count: number; items: FilesBlockerItem[]; more: number; untracked: string[] };

/** What a delete refuses or changes, from GET /api/library-folders/folder/:key. */
export interface FolderDeletion {
  deletable: boolean;
  blockers: FolderDeletionBlocker[];
  /** Unsubscribed channels and unfollowed playlists the delete sets back to the default folder */
  resets: {
    channels: Array<NamedChannel & { retiresShow: boolean }>;
    playlists: NamedPlaylist[];
  };
  removesPlexMapping: boolean;
}

/** GET /api/library-folders/folder/:key */
export interface LibraryFolderDetail {
  name: string;
  layout: LibraryLayout;
  /** titleShows: the channel's active title shows, on a TV shows folder only */
  channels: Array<{ channelId: string; name: string; videoCount: number; titleShows?: number }>;
  followers: { count: number; sample: string[] };
  playlists: Array<{ playlistId: string; name: string; videoCount: number }>;
  example: LibraryFolderExample | null;
  /** null for the main folder */
  deletion: FolderDeletion | null;
}

/** DELETE /api/subfolders/:name */
export interface DeleteFolderResult {
  deleted: true;
  resets: FolderDeletion['resets'];
  removedPlexMapping: boolean;
  /** The mapping list as saved; present only when the delete removed an entry */
  plexSubfolderLibraryMappings?: PlexSubfolderMapping[];
}

export interface ChannelTvShow {
  name: string;
  folderName: string;
  libraryFolder: string;
  path: string;
}

export interface ChannelTvState {
  layout: LibraryLayout;
  libraryFolder: string;
  folderPath: string | null;
  show: ChannelTvShow | null;
  tvFolders: string[];
  defaultFolder: string;
  hasDownloads: boolean;
  /** The server sends false only while a move covers the channel (downloads no longer lock it) */
  canSwitch: boolean;
  /** No TV shows folder exists and videos are still saved in the main folder; missing from older answers */
  mainFolderInUse?: boolean;
  /** Missing from a layout switch's answer */
  reorganize?: ChannelReorganizeState;
}

export interface EpisodeInfo {
  showName: string | null;
  season: number;
  episode: number;
  code: string;
}
