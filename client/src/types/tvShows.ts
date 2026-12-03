export type LibraryLayout = 'videos' | 'tv';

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
  canSwitch: boolean;
}

export interface EpisodeInfo {
  showName: string | null;
  season: number;
  episode: number;
  code: string;
}
