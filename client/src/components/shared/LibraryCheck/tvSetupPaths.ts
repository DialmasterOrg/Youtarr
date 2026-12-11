import type { LibraryFolder } from '../../../types/tvShows';
import type { LibraryCheckLibrary, LibraryCheckResponse, MediaServerType } from '../../../types/libraryCheck';
import { SERVER_NAMES, SERVER_ORDER, ServerRef, folderState, reportFor } from '../../../utils/libraryAttention';
import { folderKey, libraryFolderLabel as folderLabel } from '../../../utils/libraryLayouts';
import { LIBRARY_TYPE_NAMES, ServerPath, SetupServer, folderServerPath, libraryTypeName } from './libraryTypes';

// LibraryFolders/folderText's countOf; a shared module may not import a feature folder.
const countOf = (count: number, one: string, many: string): string => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

/**
 * The Start using TV shows dialog: the setup detected from folder usage and the
 * library check, and the steps to add a TV shows folder next to the Videos
 * folders, in Youtarr and on each media server.
 */

export type SetupKind = 'whole' | 'perFolder' | 'none' | 'unchecked';

export interface ServerSetup extends ServerRef {
  kind: SetupKind;
  whole: LibraryCheckLibrary | null;
  libraries: string[];
  downloadsPath: string | null;
  /** folderKey -> the library pointed at that folder itself on this server */
  folderLibraries: Record<string, string>;
}

export interface DetectedSetup {
  main: LibraryFolder | null;
  /** Videos subfolders that are Active or hold videos */
  videoFolders: LibraryFolder[];
  tvFolders: LibraryFolder[];
  mainChannels: number;
  servers: ServerSetup[];
}

const inUse = (folder: LibraryFolder): boolean => ['active', 'holdsVideos'].includes(folderState(folder));
const byLabel = (a: LibraryFolder, b: LibraryFolder): number => a.name.localeCompare(b.name);

export function detectSetup(folders: LibraryFolder[], check: LibraryCheckResponse | null, servers: ServerRef[]): DetectedSetup {
  const main = folders.find((folder) => !folder.name) ?? null;
  const mainReport = reportFor(check, '');
  return {
    main,
    videoFolders: folders.filter((folder) => folder.name && folder.layout === 'videos' && inUse(folder)).sort(byLabel),
    tvFolders: folders.filter((folder) => folder.layout === 'tv').sort(byLabel),
    mainChannels: main && main.layout === 'videos' ? main.channels : 0,
    servers: servers.map((server): ServerSetup => {
      const checkServer = check?.servers.find((entry) => entry.serverType === server.serverType);
      const folderLibraries: Record<string, string> = {};
      for (const report of check?.folders ?? []) {
        const exact = report.servers.find((entry) => entry.serverType === server.serverType)
          ?.libraries.find((library) => library.relation === 'exact');
        if (exact) folderLibraries[folderKey(report.name)] = exact.name;
      }
      const base = { ...server, downloadsPath: checkServer?.downloadsPath ?? null, folderLibraries };
      const mainEntry = mainReport?.servers.find((entry) => entry.serverType === server.serverType);
      if (!checkServer || !checkServer.reachable || !mainEntry) return { ...base, kind: 'unchecked', whole: null, libraries: [] };
      const whole = mainEntry.libraries.find((library) => library.relation === 'exact' && library.type === 'videos') ?? null;
      if (whole) return { ...base, kind: 'whole', whole, libraries: [whole.name] };
      const libraries = [...new Set(Object.values(folderLibraries))];
      return { ...base, kind: libraries.length > 0 ? 'perFolder' : 'none', whole: null, libraries };
    }),
  };
}

export function setupLines(setup: DetectedSetup): string[] {
  const lines: string[] = [];
  if (setup.videoFolders.length === 0 && setup.main && folderState(setup.main) === 'active') {
    lines.push('Everything downloads into the main folder.');
  } else if (setup.videoFolders.length > 0) {
    lines.push(`${countOf(setup.videoFolders.length, 'Videos folder', 'Videos folders')} in use: ${setup.videoFolders.map((f) => folderLabel(f.name)).join(', ')}.`);
  }
  if (setup.tvFolders.length > 0) {
    lines.push(`${countOf(setup.tvFolders.length, 'TV shows folder', 'TV shows folders')}: ${setup.tvFolders.map((f) => folderLabel(f.name)).join(', ')}.`);
  }
  if (setup.mainChannels > 0) {
    lines.push(`${countOf(setup.mainChannels, 'channel downloads', 'channels download')} straight into the main folder.`);
  }
  if (setup.servers.length === 0) {
    lines.push("No media server is connected, so Youtarr can't see your libraries. The steps cover each kind of setup.");
  }
  for (const server of setup.servers) {
    if (server.kind === 'whole' && server.whole) {
      lines.push(`${server.name}: ${server.whole.name} (${libraryTypeName(server.serverType, 'videos')}) shows your whole downloads folder.`);
    } else if (server.kind === 'perFolder') {
      lines.push(`${server.name}: a library per folder (${server.libraries.join(', ')}).`);
    } else if (server.kind === 'none') {
      lines.push(`${server.name}: no library found for your folders.`);
    } else {
      lines.push(`${server.name}: not checked.`);
    }
  }
  return lines;
}

export const MAIN_FOLDER_IN_USE_STEP = 'Videos are still saved directly in the downloads folder. Adding a TV shows folder starts with '
  + 'moving them into a Videos folder; you review the move first.';

export interface YoutarrStep {
  text: string;
  /** Closes the dialog and opens Add folder with the TV shows type */
  action?: 'addTvFolder';
  actionLabel?: string;
  /** A limit of this step, shown under it and not numbered */
  note?: string;
}

export interface ServerStep {
  text: string;
  paths?: ServerPath[];
  after?: string;
  /** Show the new library's settings under the step */
  setup?: { path: ServerPath };
}

export interface ServerStepGroup {
  serverType: SetupServer;
  name: string;
  steps: ServerStep[];
}

export interface TvFolderSteps {
  youtarr: YoutarrStep[];
  servers: ServerStepGroup[];
}

// The server's own rule (unsubscribed channels included) when it sends one; an older server's list falls back to ours.
const mainFolderInUse = (main: LibraryFolder | null): boolean => {
  if (!main || main.layout !== 'videos') return false;
  return typeof main.inUse === 'boolean' ? main.inUse : inUse(main);
};

/** Whether videos are still saved in the main folder, so a TV shows folder starts with the main folder move. */
export const isMainFolderInUse = (folders: LibraryFolder[]): boolean => mainFolderInUse(folders.find((folder) => !folder.name) ?? null);

function groupsFor(setup: DetectedSetup): ServerSetup[] {
  if (setup.servers.length > 0) return setup.servers;
  return SERVER_ORDER.map((serverType: MediaServerType) => ({
    serverType, name: SERVER_NAMES[serverType], kind: 'unchecked' as const, whole: null, libraries: [], downloadsPath: null,
    folderLibraries: {},
  }));
}

export function tvFolderSteps(setup: DetectedSetup): TvFolderSteps {
  const addTvFolder = { action: 'addTvFolder' as const, actionLabel: 'Add TV shows folder' };
  // Over a used main folder the TV shows folder comes after the main folder move: the dialog lists that move's steps
  // itself, and the move's review and result give the media server steps.
  if (mainFolderInUse(setup.main)) return { youtarr: [], servers: [] };
  const servers = groupsFor(setup).map((server): ServerStepGroup => {
    const addTv: ServerStep = {
      text: `Add a ${LIBRARY_TYPE_NAMES[server.serverType].tv} library for the new TV shows folder only:`,
      setup: { path: { text: `the new TV shows folder, as ${server.name} sees it`, copyable: false } },
    };
    if (server.kind === 'whole' && server.whole) {
      const paths = setup.videoFolders.map((videoFolder) => folderServerPath(videoFolder.name, server.downloadsPath, server.name));
      const editWhole: ServerStep = paths.length > 0
        ? { text: `Edit ${server.whole.name}: add your Videos folders, then remove ${server.whole.location}:`, paths, after: 'It keeps its type.' }
        : { text: `Edit ${server.whole.name}: add your Videos folders, then remove ${server.whole.location}. It keeps its type.` };
      return { serverType: server.serverType, name: server.name, steps: [editWhole, addTv] };
    }
    const steps = [addTv];
    if (server.kind === 'none') steps.push({ text: `Your Videos folders need a ${LIBRARY_TYPE_NAMES[server.serverType].videos} library too.` });
    return { serverType: server.serverType, name: server.name, steps };
  });
  return {
    youtarr: [
      { text: 'Add a TV shows folder.', ...addTvFolder },
      {
        text: 'Switch the channels you want as shows: Channel Settings > TV Show > TV show.',
        note: 'A channel that already has downloaded videos moves them when it switches; you review the move first.',
      },
    ],
    servers,
  };
}
