import type { LibraryCheckResponse, MediaServerType } from '../../../types/libraryCheck';
import type { ReorganizeLibraryEdit, ReorganizeRun } from '../../../types/reorganize';
import { SERVER_NAMES, SERVER_ORDER } from '../../../utils/libraryAttention';
import type { LibraryFolder } from '../../../types/tvShows';
import { folderKey } from '../../../utils/libraryLayouts';
import { StepStatus, combinedState, editStatus } from '../LibraryCheck/stepState';

/** One media server in a main folder move's result. */
export interface MainFolderServer {
  serverType: MediaServerType;
  name: string;
  downloadsPath: string | null;
  /** The move saw the server before files moved, so its edits (none: no library on the whole downloads folder) are known */
  recorded: boolean;
  edits: ReorganizeLibraryEdit[];
}

/**
 * The servers of a main folder move's steps: those the run recorded or has edits for, in the run's order, then any
 * the TV shows folder's check answers for (connected since the move). Names come from the run; a path from the check
 * when it knows one, else the run's.
 */
export function mainFolderServers(run: ReorganizeRun, check: LibraryCheckResponse | null): MainFolderServer[] {
  const recorded = run.detail.servers ?? [];
  const edits = run.libraryEdits ?? [];
  const order: MediaServerType[] = [];
  const add = (serverType: MediaServerType) => {
    if (!order.includes(serverType)) order.push(serverType);
  };
  recorded.forEach((server) => add(server.serverType));
  edits.forEach((edit) => add(edit.serverType));
  SERVER_ORDER.filter((serverType) => check?.servers.some((server) => server.serverType === serverType)).forEach(add);
  return order.map((serverType) => {
    const own = recorded.find((server) => server.serverType === serverType);
    const checked = check?.servers.find((server) => server.serverType === serverType);
    const mine = edits.filter((edit) => edit.serverType === serverType);
    return {
      serverType,
      name: own?.name ?? mine[0]?.serverName ?? checked?.name ?? SERVER_NAMES[serverType],
      downloadsPath: checked?.downloadsPath ?? own?.downloadsPath ?? mine[0]?.downloadsPath ?? null,
      recorded: Boolean(own) || mine.length > 0,
      edits: mine,
    };
  });
}

/**
 * Step 1 on a server: Done with no library on the whole downloads folder or every edit done, To do while any edit is,
 * Could not check when any could not be (or the move never saw the server).
 */
export function editsState(server: MainFolderServer): StepStatus {
  if (!server.recorded) return editStatus('unknown');
  return combinedState(server.edits.map((edit) => editStatus(edit.state))) ?? editStatus('unknown');
}

/** The Videos folders a library edit names (videosFolders), from the folder list: the target first, then the others by name. */
export function videosFoldersOf(target: string, folders: LibraryFolder[]): string[] {
  const others = folders
    .filter((folder) => folder.name && folder.layout === 'videos' && folderKey(folder.name) !== folderKey(target))
    .map((folder) => folder.name)
    .sort();
  return [target, ...others];
}
