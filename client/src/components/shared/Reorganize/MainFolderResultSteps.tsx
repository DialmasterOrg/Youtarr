import React, { useCallback, useState } from 'react';
import { Button, CircularProgress, Typography } from '../../ui';
import { RefreshCw } from '../../../lib/icons';
import type { LibraryScanAnswer } from '../../../types/libraryCheck';
import type { ReorganizeLibraryEdit, ReorganizeRun } from '../../../types/reorganize';
import { useLibraryCheck } from '../../../hooks/useLibraryCheck';
import { useLibraryFolders } from '../../../hooks/useLibraryFolders';
import { useScanAfterCheck } from '../../../hooks/useScanAfterCheck';
import { reportFor } from '../../../utils/libraryAttention';
import { folderServerPath } from '../LibraryCheck/libraryTypes';
import { scanAnswerLine, scanHintLine } from '../LibraryCheck/scanText';
import { ServerTabs } from '../LibraryCheck/ServerTabs';
import { combinedState, serverTabLabel, tvLibraryState } from '../LibraryCheck/stepState';
import { TvLibraryPanel } from '../LibraryCheck/TvLibraryPanel';
import { usePlexMappingSuggestion } from '../LibraryCheck/usePlexMappingSuggestion';
import { FolderPathsStep, OwnPathsEditStep } from './CopyPathButton';
import { GenericMainFolderSteps } from './GenericMainFolderSteps';
import { MainFolderServer, editsState, mainFolderServers, videosFoldersOf } from './mainFolderSteps';
import { ServerSteps } from './ServerSteps';
import {
  ALL_DONE_LINE, CHECK_AGAIN_CAPTION, CHECKING_LABEL, CHECKING_SERVERS_LINE, LATEST_CHECK_FAILED, nothingToChangeLine, stepsIntro,
} from './mainFolderText';
import { RUN_STEPS_HEADING, libraryEditLine } from './reorganizeText';

const STEP_BOX = 'flex flex-col gap-3 rounded-[var(--radius-ui)] bg-muted p-3';
const TABS_LABEL = 'Your steps on each media server';

export type ScanForEdit = (edit: ReorganizeLibraryEdit) => LibraryScanAnswer | null;

function EditLine({ edit, target, scan }: { edit: ReorganizeLibraryEdit; target: string; scan: LibraryScanAnswer | null }) {
  const folders = edit.videosFolders.length > 0 ? edit.videosFolders : [target];
  const paths = folders.map((name) => folderServerPath(name, edit.downloadsPath, edit.serverName));
  const { lead, tail } = libraryEditLine(edit, paths.length);
  return (
    <li className="text-sm leading-relaxed [overflow-wrap:anywhere]">
      <FolderPathsStep lead={lead} tail={tail} paths={paths} />
      {scan && <Typography variant="caption" color="text.secondary" className="mt-0.5 block">{scanAnswerLine(scan)}</Typography>}
    </li>
  );
}

/** A server the move never saw: the edit on its own path, every Videos folder named (the folder list's when no edit has them). */
function UnrecordedEditStep({ token, server, target, editFolders }: {
  token: string | null; server: MainFolderServer; target: string; editFolders: string[] | null;
}) {
  if (editFolders) return <OwnPathsEditStep ownBase={server.downloadsPath ?? ''} folders={editFolders} />;
  return <FolderListEditStep token={token} server={server} target={target} />;
}

function FolderListEditStep({ token, server, target }: { token: string | null; server: MainFolderServer; target: string }) {
  const { folders } = useLibraryFolders(token);
  return <OwnPathsEditStep ownBase={server.downloadsPath ?? ''} folders={videosFoldersOf(target, folders)} />;
}

/** Step 1 on a server: its library edits, or nothing to change. */
function EditStep({ server, target, scanForEdit }: { server: MainFolderServer; target: string; scanForEdit: ScanForEdit }) {
  if (server.edits.length === 0) return <Typography variant="body2">{nothingToChangeLine(server.name)}</Typography>;
  return (
    <ul aria-label="Library edits" className="m-0 flex list-none flex-col gap-1.5 p-0">
      {server.edits.map((edit) => (
        <EditLine key={`${edit.serverType}-${edit.libraryId}`} edit={edit} target={target} scan={scanForEdit(edit)} />
      ))}
    </ul>
  );
}

export interface MainFolderResultStepsProps {
  run: ReorganizeRun;
  token: string | null;
  /** Reads the run again, for the state of its library edits; resolves whether it could */
  onCheckAgain: () => Promise<boolean> | void;
  /** Youtarr's scan request for an edit that Check again found done */
  scanForEdit: ScanForEdit;
}

/**
 * After a main folder move that created the TV shows folder: per media server (those the run recorded and those the
 * folder's check finds), the library edit the move asks for and the new folder's TV library (its check, notes, Plex
 * mapping and scan request, as in Add folder), each with its state. With no server anywhere: the generic steps.
 */
export function MainFolderResultSteps({ run, token, onCheckAgain, scanForEdit }: MainFolderResultStepsProps) {
  const target = run.detail.target ?? '';
  const tvFolder = run.detail.tvFolder ?? '';
  // Asked once per finished run, then only by Check again: the folder list's reloads as the move ends ask nothing.
  const check = useLibraryCheck(token, { folders: [tvFolder], refetchOnFolderChange: false });
  const tvStep = useScanAfterCheck(token, check);
  // Mapping writes still out (automatic or Refresh this library): each re-checks when it answers, so a Check again meanwhile
  // would be overtaken (answered null, no scan). Check again waits for them.
  const [writing, setWriting] = useState(0);
  const { applyPlexMapping } = check;
  const applyMapping = useCallback(async (folder: string, libraryId: string) => {
    setWriting((count) => count + 1);
    try {
      await applyPlexMapping(folder, libraryId);
    } finally {
      setWriting((count) => count - 1);
    }
  }, [applyPlexMapping]);
  const mapping = usePlexMappingSuggestion(check.data, applyMapping, tvFolder);
  const [rechecking, setRechecking] = useState(false);
  // Whether the run could be read on the last Check again; null before any. A check failure is read from the check itself.
  const [runReadFailed, setRunReadFailed] = useState<boolean | null>(null);
  // useLibraryCheck asks in an effect: before that, the check reads as running, not as failed.
  const checking = check.loading || (!check.data && !check.error);
  const reports = reportFor(check.data, tvFolder)?.servers ?? [];
  const rows = mainFolderServers(run, check.data).map((server) => {
    const report = reports.find((entry) => entry.serverType === server.serverType) ?? null;
    const one = editsState(server);
    const two = tvLibraryState(report, checking);
    return { server, report, one, two, overall: combinedState([one, two]) };
  });

  const busy = rechecking || check.loading || writing > 0;
  // One button for both steps: the run's edits (and their scans) and the TV shows folder's check (and its scans).
  const checkAgain = async () => {
    setRechecking(true);
    try {
      const [runRead] = await Promise.all([Promise.resolve(onCheckAgain()), tvStep.checkFromStep()]);
      setRunReadFailed(runRead === false);
    } finally {
      setRechecking(false);
    }
  };
  // A real failure only: the run could not be read, or the check holds an error. A check a newer one overtook answers null too.
  const failed = !busy && (runReadFailed === true || (runReadFailed !== null && Boolean(check.error)));
  const checkAgainRow = (failure: boolean) => (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="small" variant="outlined" disabled={busy} onClick={() => { void checkAgain(); }} className="max-md:min-h-[44px]"
        startIcon={busy ? <CircularProgress size={14} /> : <RefreshCw size={14} />}>
        {busy ? CHECKING_LABEL : 'Check again'}
      </Button>
      <Typography variant="caption" color="text.secondary">{CHECK_AGAIN_CAPTION}</Typography>
      {failure && <Typography variant="caption" color="error">{LATEST_CHECK_FAILED}</Typography>}
    </div>
  );

  if (rows.length === 0) {
    if (checking) {
      return (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><CircularProgress size={16} /><span>{CHECKING_SERVERS_LINE}</span></div>
      );
    }
    // A failed check knows of no server: the generic steps, and a way to ask again (a server it finds brings its own steps).
    return (
      <GenericMainFolderSteps token={token} target={target} tvFolder={tvFolder}>
        {check.error && checkAgainRow(!busy)}
      </GenericMainFolderSteps>
    );
  }

  const editFolders = (run.libraryEdits ?? []).find((edit) => edit.videosFolders.length > 0)?.videosFolders ?? null;
  const allDone = rows.every((row) => row.overall?.state === 'done');

  return (
    <section className={STEP_BOX}>
      <div className="flex flex-col gap-0.5">
        <Typography variant="body2" component="h3" className="font-semibold">{RUN_STEPS_HEADING}</Typography>
        <Typography variant="body2" color="text.secondary">{stepsIntro(rows.map((row) => row.server.name))}</Typography>
      </div>
      <ServerTabs label={TABS_LABEL} tabs={rows.map(({ server, report, one, two, overall }) => {
        const checkServer = check.data?.servers.find((entry) => entry.serverType === server.serverType);
        return {
          key: server.serverType,
          label: serverTabLabel(server.name, overall),
          content: (
            <ServerSteps
              server={server.serverType}
              stepOne={server.recorded
                ? <EditStep server={server} target={target} scanForEdit={scanForEdit} />
                : <UnrecordedEditStep token={token} server={server} target={target} editFolders={editFolders} />}
              stepOneState={one}
              stepTwo={(
                <TvLibraryPanel folder={tvFolder} server={server} downloadsPath={server.downloadsPath} report={report}
                  checking={checking} serverError={checkServer?.error ?? null} checkError={check.data ? null : check.error}
                  scan={tvStep.scanFor(tvFolder, server.serverType)} onApplyPlexMapping={applyMapping} keepSetupRows
                  mapping={server.serverType === 'plex' ? mapping : undefined} />
              )}
              stepTwoState={two}
              hint={scanHintLine(server.serverType)}
            />
          ),
        };
      })} />
      {allDone && <Typography variant="body2">{ALL_DONE_LINE}</Typography>}
      {checkAgainRow(failed)}
    </section>
  );
}
