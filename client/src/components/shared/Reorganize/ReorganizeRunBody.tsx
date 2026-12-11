import React from 'react';
import { Alert, Button, Chip, LinearProgress, Typography } from '../../ui';
import type { ReorganizeLibraryEdit, ReorganizeRun } from '../../../types/reorganize';
import type { LibraryFolder } from '../../../types/tvShows';
import { useConfig } from '../../../hooks/useConfig';
import { useLibraryFolders } from '../../../hooks/useLibraryFolders';
import { folderKey } from '../../../utils/libraryLayouts';
import { SetupRows } from '../LibraryCheck/SetupRows';
import { SetupServer, folderServerPath, ownFolderPath } from '../LibraryCheck/libraryTypes';
import { scanAnswerLine, scanHintLine } from '../LibraryCheck/scanText';
import type { LibraryScanAnswer } from '../../../types/libraryCheck';
import { FolderPathsStep, OwnPathsEditStep } from './CopyPathButton';
import WatchRestoreLines from './WatchRestoreLines';
import {
  CLOSE_NOTE, EDIT_STATE_LABELS, GENERIC_SCAN_STEP, OWN_PATH_CAVEAT, RUN_STEPS_HEADING, failureLine, libraryEditLine,
  moreLine, progressLine, resultLines, scanLine, staysLine, tvFolderAsked,
} from './reorganizeText';

const GENERIC_SERVERS: SetupServer[] = ['plex', 'jellyfin', 'emby', 'kodi'];
const STEP_BOX = 'flex flex-col gap-2 rounded-[var(--radius-ui)] bg-muted p-3';
const noScan = (): LibraryScanAnswer | null => null;

type ScanForEdit = (edit: ReorganizeLibraryEdit) => LibraryScanAnswer | null;

export interface ReorganizeRunBodyProps {
  run: ReorganizeRun;
  token: string | null;
  onRetry: () => void;
  retrying: boolean;
  /** Reads the run again, for the state of its library edits */
  onCheckAgain: () => void;
  /** Youtarr's scan request for an edit that Check again found done */
  scanForEdit?: ScanForEdit;
}

function Running({ run }: { run: ReorganizeRun }) {
  const done = run.moved + run.failed;
  return (
    <div className="flex flex-col gap-2">
      <Typography variant="body2">{progressLine(run.kind, done, run.total)}</Typography>
      <LinearProgress
        variant={run.total > 0 ? 'determinate' : 'indeterminate'}
        value={run.total > 0 ? Math.round((done / run.total) * 100) : undefined}
      />
      <Typography variant="caption" color="text.secondary">{CLOSE_NOTE}</Typography>
    </div>
  );
}

function EditLine({ edit, target, scan }: { edit: ReorganizeLibraryEdit; target: string; scan: LibraryScanAnswer | null }) {
  const folders = edit.videosFolders.length > 0 ? edit.videosFolders : [target];
  const paths = folders.map((name) => folderServerPath(name, edit.downloadsPath, edit.serverName));
  const { lead, tail } = libraryEditLine(edit, paths.length);
  return (
    <li className="text-sm leading-relaxed">
      <FolderPathsStep lead={lead} tail={tail} paths={paths} />{' '}
      <Chip size="small" variant="outlined" color={edit.state === 'done' ? 'success' : 'default'} label={EDIT_STATE_LABELS[edit.state]}
        className="align-middle" />
      <Typography variant="caption" color="text.secondary" className="mt-0.5 block">
        {scan ? scanAnswerLine(scan) : scanHintLine(edit.serverType)}
      </Typography>
    </li>
  );
}

// The Videos folders the server would name (videosFolders): the target first, then the other Videos folders.
function videosFoldersOf(target: string, folders: LibraryFolder[]): string[] {
  const others = folders
    .filter((folder) => folder.name && folder.layout === 'videos' && folderKey(folder.name) !== folderKey(target))
    .map((folder) => folder.name)
    .sort();
  return [target, ...others];
}

/** With no media server recorded: the same steps on Youtarr's own paths. */
function GenericMainFolderSteps({ token, target, tvFolder }: { token: string | null; target: string; tvFolder: string }) {
  const { config } = useConfig(token);
  const { folders } = useLibraryFolders(token);
  const ownBase = config.youtubeOutputDirectory || '';
  return (
    <section className={STEP_BOX}>
      <Typography variant="body2" className="font-semibold">{RUN_STEPS_HEADING}</Typography>
      <OwnPathsEditStep ownBase={ownBase} folders={videosFoldersOf(target, folders)} />
      <Typography variant="body2">{GENERIC_SCAN_STEP}</Typography>
      {GENERIC_SERVERS.map((server) => (
        <SetupRows key={server} server={server} layout="tv" path={ownFolderPath(tvFolder, ownBase, server)} />
      ))}
      {ownBase && <Typography variant="caption" color="text.secondary">{OWN_PATH_CAVEAT}</Typography>}
    </section>
  );
}

/** After a main folder move: the library edits it asks for, then the new TV shows folder's library on each server. */
function MainFolderSteps({ run, token, onCheckAgain, scanForEdit }: Pick<ReorganizeRunBodyProps, 'run' | 'token' | 'onCheckAgain'>
  & { scanForEdit: ScanForEdit }) {
  const edits = run.libraryEdits ?? [];
  const servers = run.detail.servers ?? [];
  const target = run.detail.target ?? '';
  const tvFolder = run.detail.tvFolder ?? '';
  if (edits.length === 0 && servers.length === 0) return <GenericMainFolderSteps token={token} target={target} tvFolder={tvFolder} />;
  return (
    <section className={STEP_BOX}>
      <Typography variant="body2" className="font-semibold">{RUN_STEPS_HEADING}</Typography>
      {edits.length > 0 && (
        <>
          <ul aria-label="Library edits" className="m-0 flex list-none flex-col gap-1.5 p-0">
            {edits.map((edit) => (
              <EditLine key={`${edit.serverType}-${edit.libraryId}`} edit={edit} target={target} scan={scanForEdit(edit)} />
            ))}
          </ul>
          <div>
            <Button size="small" variant="outlined" onClick={onCheckAgain}>Check again</Button>
          </div>
        </>
      )}
      {servers.map((server) => (
        <SetupRows key={server.serverType} server={server.serverType} layout="tv" path={folderServerPath(tvFolder, server.downloadsPath, server.name)} />
      ))}
    </section>
  );
}

const SEVERITY = { completed: 'success', partial: 'warning', failed: 'error' } as const;

/** A move's progress while it runs, then its result: what moved, what did not and why, the scans, watch state and the steps left. */
function ReorganizeRunBody({ run, token, onRetry, retrying, onCheckAgain, scanForEdit = noScan }: ReorganizeRunBodyProps) {
  if (run.status === 'running') return <Running run={run} />;
  const lines = resultLines(run);
  const { detail } = run;
  const canRetry = run.status === 'partial' || run.status === 'failed';
  const mainFolder = run.kind === 'mainFolder';
  // Without a TV shows folder a library on the whole downloads folder keeps showing the videos: no steps.
  const showSteps = mainFolder && tvFolderAsked(run) && (run.status === 'completed' || detail.tvFolderCreated === true);
  return (
    <div className="flex flex-col gap-3">
      <Alert severity={SEVERITY[run.status]}>
        {lines.map((line) => <Typography key={line} variant="body2">{line}</Typography>)}
        {run.error && <Typography variant="body2">{run.error}</Typography>}
        {run.failures.length > 0 && (
          <ul aria-label="Not moved" className="m-0 mt-1 flex max-h-[240px] list-none flex-col gap-0.5 overflow-auto p-0">
            {run.failures.map((failure, index) => (
              <li key={`${failure.youtubeId ?? failure.name ?? ''}-${index}`}>
                <Typography variant="body2" className="break-words">{failureLine(failure)}</Typography>
              </li>
            ))}
          </ul>
        )}
        {run.failuresOmitted > 0 && <Typography variant="body2">{moreLine(run.failuresOmitted)}</Typography>}
        {mainFolder && detail.tvFolderError && <Typography variant="body2">{detail.tvFolderError}</Typography>}
        {canRetry && (
          <div className="mt-2">
            <Button size="small" variant="outlined" onClick={onRetry} loading={retrying} disabled={retrying}>Retry</Button>
          </div>
        )}
      </Alert>
      {mainFolder && (detail.stays ?? []).length > 0 && (
        <Typography variant="body2" color="text.secondary">{staysLine(detail.stays ?? [], 0)}</Typography>
      )}
      {(detail.scans ?? []).map((scan) => (
        <Typography key={scan.serverType} variant="body2" color="text.secondary">{scanLine(scan)}</Typography>
      ))}
      <WatchRestoreLines watchState={run.watchState ?? []} />
      {showSteps && <MainFolderSteps run={run} token={token} onCheckAgain={onCheckAgain} scanForEdit={scanForEdit} />}
    </div>
  );
}

export default ReorganizeRunBody;
