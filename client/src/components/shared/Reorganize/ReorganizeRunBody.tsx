import React from 'react';
import { Alert, Button, LinearProgress, Typography } from '../../ui';
import type { ReorganizeRun } from '../../../types/reorganize';
import type { LibraryScanAnswer } from '../../../types/libraryCheck';
import { MainFolderResultSteps, ScanForEdit } from './MainFolderResultSteps';
import WatchRestoreLines from './WatchRestoreLines';
import { scanLines } from './mainFolderText';
import { CLOSE_NOTE, failureLine, moreLine, progressLine, resultLines, staysLine, tvFolderAsked } from './reorganizeText';

const noScan = (): LibraryScanAnswer | null => null;

export interface ReorganizeRunBodyProps {
  run: ReorganizeRun;
  token: string | null;
  onRetry: () => void;
  retrying: boolean;
  /** Reads the run again, for the state of its library edits; resolves whether it could */
  onCheckAgain: () => Promise<boolean> | void;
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
      {scanLines(detail.scans ?? []).map((line) => (
        <Typography key={line} variant="body2" color="text.secondary">{line}</Typography>
      ))}
      <WatchRestoreLines watchState={run.watchState ?? []} />
      {/* Keyed by run: a finished Retry asks its servers once more. */}
      {showSteps && <MainFolderResultSteps key={run.id} run={run} token={token} onCheckAgain={onCheckAgain} scanForEdit={scanForEdit} />}
    </div>
  );
}

export default ReorganizeRunBody;
