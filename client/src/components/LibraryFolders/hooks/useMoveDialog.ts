import { useCallback, useRef, useState } from 'react';
import type { ReorganizeChange, ReorganizeProgressMessage, ReorganizeRun } from '../../../types/reorganize';
import { LIBRARY_FOLDERS_UPDATED_EVENT } from '../../../hooks/useLibraryFolders';
import { SUBFOLDERS_UPDATED_EVENT } from '../../../hooks/useSubfolders';
import { useSocketEvents } from '../../../hooks/useSocketEvents';
import { REORGANIZE_PROGRESS_MESSAGE } from '../../shared/Reorganize';
import type { MainFolderMoveOptions, ReviewMoveOptions } from '../LibraryFoldersContext';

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
  /** The move dialog closed after a main folder move created a TV shows folder whose media server step no caller showed */
  onServersStep: (createdFolder: string) => void;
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
 * The Library folders page's move dialog: which review or move it shows, whether the move it started still runs when
 * it closes, and the hand-over of a TV shows folder a main folder move created to its media server step.
 */
export function useMoveDialog({ select, onServersStep }: UseMoveDialogOptions) {
  const [moveView, setMoveView] = useState<MoveView | null>(null);
  // Whether the dialog's review started a move, and whether it (or its Retry) still runs, for closing the dialog.
  const moveState = useRef({ started: false, running: false });
  // The TV shows folder a main folder move created, whose media server step opens once the move dialog closes.
  const serversStepAfterMove = useRef<string | null>(null);

  const reviewMove = useCallback((change: ReorganizeChange, options: ReviewMoveOptions = {}) => {
    moveState.current = { started: false, running: false };
    setMoveView({ change, runId: null, ...options });
  }, []);
  const openRun = useCallback((runId: number) => {
    moveState.current = { started: false, running: false };
    setMoveView({ change: null, runId });
  }, []);
  // Every main folder move goes through here, so whoever opened it, a created TV shows folder is selected and its
  // media server step follows: in the caller's own Add folder, else in one opened after the move dialog.
  const reviewMainFolderMove = useCallback((tvFolder: string | null, options: MainFolderMoveOptions = {}) => {
    const { onTvFolderCreated, ...reviewOptions } = options;
    serversStepAfterMove.current = null;
    reviewMove(tvFolder === null ? { kind: 'mainFolder' } : { kind: 'mainFolder', tvFolder }, {
      ...reviewOptions,
      onFinished: (run: ReorganizeRun) => {
        reviewOptions.onFinished?.(run);
        const created = createdTvFolder(run, tvFolder);
        if (created === null) return;
        select(created);
        if (onTvFolderCreated) onTvFolderCreated(created);
        else serversStepAfterMove.current = created;
      },
    });
  }, [reviewMove, select]);

  const onProgress = (message: ReorganizeProgressMessage) => {
    if (message.status !== 'running') {
      // Whoever started it: a main folder move that ended in the background, or a Retry from View the last move.
      if (message.kind === 'mainFolder') reloadFolders();
      return;
    }
    // A Retry runs under a new id. One move runs at a time, so a running move of the kind the dialog started is that move.
    if (moveState.current.started && moveView?.change?.kind === message.kind) moveState.current.running = true;
  };
  useSocketEvents<ReorganizeProgressMessage>(PROGRESS_TYPES, onProgress, ignoreReconnect);

  const dialog: MoveDialogProps | null = moveView && {
    change: moveView.change,
    runId: moveView.runId,
    onCloseAutoFocus: moveView.onCloseAutoFocus,
    onStarted: () => { moveState.current = { started: true, running: true }; },
    onFinished: (run: ReorganizeRun) => {
      moveState.current.running = false;
      if (moveView.change) reloadFolders();
      moveView.onFinished?.(run);
    },
    onClose: () => {
      const closedWhileRunning = moveState.current.running;
      const createdFolder = serversStepAfterMove.current;
      serversStepAfterMove.current = null;
      setMoveView(null);
      if (closedWhileRunning) moveView.onClosedWhileRunning?.();
      if (createdFolder !== null) onServersStep(createdFolder);
    },
  };

  return { reviewMainFolderMove, openRun, dialog };
}
