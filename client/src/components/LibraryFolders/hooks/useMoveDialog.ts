import { useCallback, useRef, useState } from 'react';
import type { ReorganizeChange, ReorganizeProgressMessage, ReorganizeRun } from '../../../types/reorganize';
import { LIBRARY_FOLDERS_UPDATED_EVENT } from '../../../hooks/useLibraryFolders';
import { SUBFOLDERS_UPDATED_EVENT } from '../../../hooks/useSubfolders';
import { useSocketEvents } from '../../../hooks/useSocketEvents';
import { REORGANIZE_PROGRESS_MESSAGE } from '../../shared/Reorganize';
import type { ReviewMoveOptions } from '../LibraryFoldersContext';

const PROGRESS_TYPES = [REORGANIZE_PROGRESS_MESSAGE] as const;

/** The page's move dialog: the review of a change, or a move to show. */
interface MoveView extends ReviewMoveOptions {
  change: ReorganizeChange | null;
  runId: number | null;
}

/** What the page's move dialog is given while it is open. */
export interface MoveDialogProps {
  change: ReorganizeChange | null;
  runId: number | null;
  onCloseAutoFocus?: (event: Event) => void;
  onStarted: () => void;
  onFinished: (run: ReorganizeRun) => void;
  onClose: () => void;
}

export interface UseMoveDialogOptions {
  /** Select a TV shows folder a main folder move created */
  select: (name: string) => void;
  /** Focus the page, for when the move dialog closes after the dialog its review came from closed */
  focusPage: () => void;
}

/** The TV shows folder a finished main folder move created, whatever its status; null when it created none. */
function createdTvFolder(run: ReorganizeRun, tvFolder: string | null): string | null {
  if (run.detail.tvFolderCreated !== true) return null;
  return run.detail.tvFolder || tvFolder;
}

/** A finished move changes folders, the default folder and the settings that name them: reload them, as after a create. */
function reloadFolders() {
  window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT));
  window.dispatchEvent(new Event(LIBRARY_FOLDERS_UPDATED_EVENT));
}

// A reconnect reloads no folder list, so an install that never moves anything sends nothing new (the summary reloads).
const ignoreReconnect = (): void => undefined;

/**
 * The Library folders page's move dialog: which review or move it shows, telling the dialog a review came from that
 * the move started (it closes then), and selecting a TV shows folder a main folder move created. The move's result
 * holds the media server steps, so nothing opens after it.
 */
export function useMoveDialog({ select, focusPage }: UseMoveDialogOptions) {
  const [moveView, setMoveView] = useState<MoveView | null>(null);
  // The review started its move, so the dialog it came from (it passed onStarted) has closed.
  const started = useRef(false);

  const reviewMove = useCallback((change: ReorganizeChange, options: ReviewMoveOptions = {}) => {
    started.current = false;
    setMoveView({ change, runId: null, ...options });
  }, []);
  const openRun = useCallback((runId: number) => {
    started.current = false;
    setMoveView({ change: null, runId });
  }, []);
  // Every main folder move goes through here, so whoever opened it, a created TV shows folder is selected.
  const reviewMainFolderMove = useCallback((tvFolder: string | null, options: ReviewMoveOptions = {}) => {
    reviewMove(tvFolder === null ? { kind: 'mainFolder' } : { kind: 'mainFolder', tvFolder }, {
      ...options,
      onFinished: (run: ReorganizeRun) => {
        options.onFinished?.(run);
        const created = createdTvFolder(run, tvFolder);
        if (created !== null) select(created);
      },
    });
  }, [reviewMove, select]);

  // Whoever started it: a main folder move that ended in the background, or a Retry from View the last move.
  const onProgress = (message: ReorganizeProgressMessage) => {
    if (message.status !== 'running' && message.kind === 'mainFolder') reloadFolders();
  };
  useSocketEvents<ReorganizeProgressMessage>(PROGRESS_TYPES, onProgress, ignoreReconnect);

  const dialog: MoveDialogProps | null = moveView && {
    change: moveView.change,
    runId: moveView.runId,
    // With the dialog the review came from gone, Radix would drop focus on the body: it goes to the page instead,
    // unless that dialog's own focus target still took it.
    onCloseAutoFocus: moveView.onStarted ? (event: Event) => {
      moveView.onCloseAutoFocus?.(event);
      if (event.defaultPrevented || !started.current) return;
      event.preventDefault();
      focusPage();
    } : moveView.onCloseAutoFocus,
    onStarted: () => {
      started.current = true;
      moveView.onStarted?.();
    },
    onFinished: (run: ReorganizeRun) => {
      if (moveView.change) reloadFolders();
      moveView.onFinished?.(run);
    },
    onClose: () => setMoveView(null),
  };

  return { reviewMainFolderMove, openRun, dialog };
}
