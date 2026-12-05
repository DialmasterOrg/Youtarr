import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../ui';
import { cn } from '../../lib/cn';
import type { LibraryFolder, LibraryLayout } from '../../types/tvShows';
import type { MediaServerType } from '../../types/libraryCheck';
import type { ReorganizeChange, ReorganizeProgressMessage, ReorganizeRun } from '../../types/reorganize';
import type { PlexLibrary } from '../../utils/plexLibraries';
import type { ConfigState, DeploymentEnvironment, PlatformManagedState, SnackbarState } from '../Configuration/types';
import { LIBRARY_FOLDERS_UPDATED_EVENT, useLibraryFolders } from '../../hooks/useLibraryFolders';
import { SUBFOLDERS_UPDATED_EVENT } from '../../hooks/useSubfolders';
import { useLibraryCheck } from '../../hooks/useLibraryCheck';
import { useScanAfterCheck } from '../../hooks/useScanAfterCheck';
import { useMediaServerStatus } from '../../hooks/useMediaServerStatus';
import { useContainerWidth } from '../../hooks/useContainerWidth';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useSocketEvents } from '../../hooks/useSocketEvents';
import { SERVER_ORDER, buildAttention, joinNames, serversOf } from '../../utils/libraryAttention';
import { folderKey } from '../../utils/libraryLayouts';
import { HEADER_HEIGHT_DESKTOP } from '../layout/navLayoutConstants';
import { REORGANIZE_PROGRESS_MESSAGE, ReorganizeDialog } from '../shared/Reorganize';
import { LibraryPageProvider, LibraryPageValue, ReviewMoveOptions } from './LibraryFoldersContext';
import { useSelectedFolder } from './hooks/useSelectedFolder';
import { useLibraryFolderDetail } from './hooks/useLibraryFolderDetail';
import { useReorganizeSummary } from './hooks/useReorganizeSummary';
import { folderLabel, otherLayout } from './folderText';
import { AttentionStrip } from './components/AttentionStrip';
import { CheckBanners } from './components/CheckBanners';
import { FolderDetailScreen } from './components/FolderDetailScreen';
import { FolderInspector } from './components/FolderInspector';
import { FolderShelf } from './components/FolderShelf';
import { LibraryGuide } from './components/LibraryGuide';
import { NoTvFoldersRow } from './components/NoTvFoldersRow';
import { PageHeader } from './components/PageHeader';
import { AddFolderDialog } from './components/dialogs/AddFolderDialog';
import { DeleteFolderDialog } from './components/dialogs/DeleteFolderDialog';
import { StartTvShowsDialog } from './components/dialogs/StartTvShowsDialog';

const TWO_COLUMN_MIN_WIDTH = 1012;
const PHONE_QUERY = '(max-width: 767px)';
const INCLUDE: Array<'usage' | 'files'> = ['usage', 'files'];
const INSPECTOR_GAP = 16;
const PROGRESS_TYPES = [REORGANIZE_PROGRESS_MESSAGE] as const;

/** The page's move dialog: the review of a change, or a move to show. */
interface MoveView extends ReviewMoveOptions {
  change: ReorganizeChange | null;
  runId: number | null;
}

/** A finished move changes folders, the default folder and the settings that name them: reload them, as after a create. */
function reloadFolders() {
  window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT));
  window.dispatchEvent(new Event(LIBRARY_FOLDERS_UPDATED_EVENT));
}

// A reconnect reloads no folder list, so an install that never moves anything sends nothing new (the summary reloads).
const ignoreReconnect = (): void => undefined;

export interface LibraryFoldersProps {
  token: string | null;
  config: ConfigState;
  isPlatformManaged: PlatformManagedState;
  deploymentEnvironment: DeploymentEnvironment;
  plexLibraries: PlexLibrary[];
  setSnackbar: (state: SnackbarState) => void;
}

/** Settings > Library folders (/settings/library, /settings/library/:folder). */
export default function LibraryFolders({
  token, config, isPlatformManaged, deploymentEnvironment, plexLibraries, setSnackbar,
}: LibraryFoldersProps) {
  const [measureRef, width] = useContainerWidth<HTMLDivElement>();
  const twoColumn = width === null ? null : width >= TWO_COLUMN_MIN_WIDTH;
  const phone = useMediaQuery(PHONE_QUERY);
  const library = useLibraryFolders(token, { include: INCLUDE });
  const checkResult = useLibraryCheck(token);
  const { status: serverStatus, loading: serverStatusLoading } = useMediaServerStatus(token);
  const configuredServers = useMemo(() => SERVER_ORDER.filter((type) => serverStatus[type]), [serverStatus]);
  const { detail: mainDetail } = useLibraryFolderDetail(token, '');
  const { summary } = useReorganizeSummary(token);
  const selection = useSelectedFolder({
    folders: library.folders, loaded: library.loaded, loading: library.loading, error: library.error, twoColumn,
  });
  // The guide's default is decided once, here: the narrow detail screen unmounts the guide, and a
  // remount after the first TV shows folder was created would otherwise decide "folded".
  const [guideDefaultOpen, setGuideDefaultOpen] = useState<boolean | null>(null);
  if (guideDefaultOpen === null && library.loaded) {
    setGuideDefaultOpen(!phone && !library.folders.some((folder) => folder.layout === 'tv'));
  }
  const [addLayout, setAddLayout] = useState<LibraryLayout | null>(null);
  const [startTvOpen, setStartTvOpen] = useState(false);
  const [deleteFolder, setDeleteFolder] = useState<LibraryFolder | null>(null);
  const [focusTarget, setFocusTarget] = useState<LibraryPageValue['focusTarget']>(null);
  const [focusRow, setFocusRow] = useState<string | null>(null);
  const [deletedFocus, setDeletedFocus] = useState<LibraryFolder | null>(null);
  const [moveView, setMoveView] = useState<MoveView | null>(null);
  const shelfHeadings = useRef<Record<LibraryLayout, HTMLHeadingElement | null>>({ videos: null, tv: null });

  const notify = useCallback((message: string, severity: SnackbarState['severity'] = 'success') => (
    setSnackbar({ open: true, message, severity })
  ), [setSnackbar]);
  const { data: checkData, loading: checkLoading, error: checkError, lastCheckedAt, refetch: refetchCheck, applyPlexMapping } = checkResult;
  const check = useMemo(() => ({
    data: checkData, loading: checkLoading, error: checkError, lastCheckedAt, refetch: refetchCheck, applyPlexMapping,
  }), [checkData, checkLoading, checkError, lastCheckedAt, refetchCheck, applyPlexMapping]);
  const servers = useMemo(() => serversOf(check, configuredServers), [check, configuredServers]);
  const { checkFromStep, scanFor } = useScanAfterCheck(token, check);

  const { select } = selection;
  const jumpTo = useCallback((folder: string, serverType?: MediaServerType) => {
    setFocusTarget({ folder, serverType });
    select(folder);
  }, [select]);
  const clearFocusTarget = useCallback(() => setFocusTarget(null), []);
  const openStartTv = useCallback(() => setStartTvOpen(true), []);
  const clearFocusRow = useCallback(() => setFocusRow(null), []);
  // Whether the dialog's review started a move, and whether it (or its Retry) still runs, for closing the dialog.
  const moveState = useRef({ started: false, running: false });
  const reviewMove = useCallback((change: ReorganizeChange, options: ReviewMoveOptions = {}) => {
    moveState.current = { started: false, running: false };
    setMoveView({ change, runId: null, ...options });
  }, []);
  const openRun = useCallback((runId: number) => {
    moveState.current = { started: false, running: false };
    setMoveView({ change: null, runId });
  }, []);
  const moveStarted = () => { moveState.current = { started: true, running: true }; };
  const moveFinished = (run: ReorganizeRun) => {
    moveState.current.running = false;
    if (moveView?.change) reloadFolders();
    moveView?.onFinished?.(run);
  };
  const closeMove = () => {
    const view = moveView;
    const closedWhileRunning = moveState.current.running;
    setMoveView(null);
    if (closedWhileRunning) view?.onClosedWhileRunning?.();
  };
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

  const value: LibraryPageValue = {
    token, config, isPlatformManaged, timeZone: deploymentEnvironment.timezone ?? null, phone, twoColumn: twoColumn === true,
    folders: library.folders, guideDefaultOpen, mainDetail, check, checkFromStep, scanFor, configuredServers,
    serversKnown: !serverStatusLoading || checkData !== null, servers, plexLibraries,
    selectFolder: select,
    openAddFolder: setAddLayout,
    openStartTv,
    openDelete: setDeleteFolder,
    jumpTo,
    focusTarget,
    clearFocusTarget,
    notify,
    summary,
    reviewMove,
    openRun,
  };

  const attention = buildAttention(library.folders, check, configuredServers);
  const tvFolders = library.folders.filter((folder) => folder.layout === 'tv');
  const videoFolders = library.folders.filter((folder) => folder.layout === 'videos');
  const shelfProps = {
    selectedName: selection.selected?.name ?? null,
    focusName: focusRow,
    onFocused: clearFocusRow,
  };
  // Keyed so the Videos folders shelf keeps its own DOM and state when the TV shows shelf comes or goes.
  const videoShelf = (
    <FolderShelf key="videos" layout="videos" folders={videoFolders} {...shelfProps}
      headingRef={(element) => { shelfHeadings.current.videos = element; }} />
  );
  const shelves = tvFolders.length > 0 ? (
    <>
      <FolderShelf key="tv" layout="tv" folders={tvFolders} {...shelfProps} headingRef={(element) => { shelfHeadings.current.tv = element; }} />
      {videoShelf}
    </>
  ) : (
    <>{videoShelf}<NoTvFoldersRow key="no-tv" /></>
  );
  const body = library.error ? (
    <div role="alert" className="flex items-center gap-3 rounded-ui border border-destructive bg-card px-3 py-2.5 text-[13px]">
      <span className="flex-1">{library.error}</span>
      <Button variant="text" onClick={() => { void library.refetch(); }} className={phone ? 'min-h-[44px]' : undefined}>Retry</Button>
    </div>
  ) : !library.loaded ? (
    <div aria-busy="true" className="flex flex-col gap-4">
      {[0, 1].map((key) => <div key={key} className="h-32 animate-pulse rounded-ui border border-border bg-card" />)}
    </div>
  ) : shelves;

  const back = () => {
    setFocusRow(selection.selected?.name ?? null);
    selection.backToList();
  };
  const onDeleted = (folder: LibraryFolder, stepServers: string[] = []) => {
    setDeleteFolder(null);
    // The dialog's "Your step" lines close with it, so the toast repeats the step.
    notify(stepServers.length > 0
      ? `Deleted ${folderLabel(folder.name)}. Your step: remove or edit its library on ${joinNames(stepServers)}.`
      : `Deleted ${folderLabel(folder.name)}`);
    setDeletedFocus(folder);
    selection.leaveFolder();
  };
  const selectedKey = selection.selected ? folderKey(selection.selected.name) || '~main' : null;
  const detailKey = twoColumn === false ? selectedKey : null;
  const shelvesShown = twoColumn !== null && detailKey === null && library.loaded && !library.error;

  // After a delete, focus the heading of the shelf the folder was on once the
  // refetched list no longer holds it; deleting the last TV shows folder removes that shelf.
  useEffect(() => {
    if (!deletedFocus) return;
    if (library.error) {
      setDeletedFocus(null);
      return;
    }
    if (!shelvesShown || library.folders.some((folder) => folderKey(folder.name) === folderKey(deletedFocus.name))) return;
    (shelfHeadings.current[deletedFocus.layout] ?? shelfHeadings.current[otherLayout(deletedFocus.layout)])?.focus();
    setDeletedFocus(null);
  }, [deletedFocus, shelvesShown, library.folders, library.error]);

  // A detail screen opens at the top of the window, so its back bar is in view.
  useEffect(() => {
    if (detailKey !== null) window.scrollTo(0, 0);
  }, [detailKey]);

  return (
    <LibraryPageProvider value={value}>
      <div className={cn('mx-auto w-full max-w-[1088px]', phone ? 'px-4 pb-6 pt-4' : 'px-6 pb-16 pt-5')}>
        {/* No padding here: the two-column breakpoint measures the content box. */}
        <div ref={measureRef}>
          {detailKey !== null && selection.selected ? (
            <FolderDetailScreen folder={selection.selected} onBack={back} />
          ) : (
            <div className={cn('flex flex-col gap-4', twoColumn === false && 'mx-auto max-w-[720px]')}>
              <PageHeader />
              <CheckBanners missingName={selection.missingName} onDismissMissing={selection.dismissMissing} />
              <LibraryGuide />
              {check.data && <AttentionStrip items={attention} />}
              {twoColumn ? (
                <div className="grid grid-cols-[minmax(560px,1fr)_432px] items-start gap-5">
                  <div className="flex flex-col gap-6">{body}</div>
                  {/* Keyed by folder: the aside is the scroll container, so a new folder starts at the top. */}
                  <aside key={selectedKey ?? '~none'} id="library-inspector" aria-labelledby="insp-title"
                    className="sticky overflow-y-auto overscroll-contain rounded-ui border border-border bg-card"
                    style={{ top: HEADER_HEIGHT_DESKTOP + INSPECTOR_GAP, maxHeight: `calc(100vh - ${HEADER_HEIGHT_DESKTOP + 2 * INSPECTOR_GAP}px)` }}>
                    {selection.selected ? (
                      <FolderInspector folder={selection.selected} />
                    ) : (
                      <div aria-busy="true" className="h-64 animate-pulse" />
                    )}
                  </aside>
                </div>
              ) : (
                twoColumn === false && <div className="flex flex-col gap-6">{body}</div>
              )}
            </div>
          )}
        </div>
      </div>
      {addLayout && (
        <AddFolderDialog open initialLayout={addLayout} onClose={() => setAddLayout(null)}
          onCreated={(name) => select(name)} />
      )}
      {startTvOpen && <StartTvShowsDialog open onClose={() => setStartTvOpen(false)} />}
      {deleteFolder && <DeleteFolderDialog folder={deleteFolder} onClose={() => setDeleteFolder(null)} onDeleted={onDeleted} />}
      {moveView && (
        <ReorganizeDialog open token={token} change={moveView.change} initialRunId={moveView.runId}
          onStarted={moveStarted} onFinished={moveFinished} onClose={closeMove} onCloseAutoFocus={moveView.onCloseAutoFocus} />
      )}
    </LibraryPageProvider>
  );
}
