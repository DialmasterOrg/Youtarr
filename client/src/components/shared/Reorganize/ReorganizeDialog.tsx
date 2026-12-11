import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, TextField } from '../../ui';
import type { ReorganizeChange, ReorganizePreview, ReorganizeRun } from '../../../types/reorganize';
import { serverErrorMessage } from '../../../utils/requestError';
import { useMainFolderTarget } from './hooks/useMainFolderTarget';
import { useReorganizePreview } from './hooks/useReorganizePreview';
import { useStartReorganize } from './hooks/useStartReorganize';
import { useReorganizeRun } from './hooks/useReorganizeRun';
import { useScanAfterRunCheck } from '../../../hooks/useScanAfterCheck';
import ReorganizePreviewBody from './ReorganizePreviewBody';
import ReorganizeRunBody from './ReorganizeRunBody';
import { MAIN_FOLDER_TITLE, applyLabel, dialogTitle, mainFolderNamedBySettings, runTitle } from './reorganizeText';

const REVIEW_TITLE = 'Review the move';
const BAD_REQUEST = 400;
const APPLY_FAILED_MESSAGE = 'Failed to start the move';
const RETRY_FAILED_MESSAGE = 'Failed to retry the move';

export interface ReorganizeDialogProps {
  open: boolean;
  token: string | null;
  /** The change to review and start; null when opened on a run */
  change: ReorganizeChange | null;
  /** Open on this run instead of a review */
  initialRunId?: number | null;
  /** Runs before the move starts (a settings save); a rejection keeps the move from starting and shows its text */
  beforeApply?: () => Promise<void>;
  /** The move started (a channel's new folder is saved), with the resolved change it was started with */
  onStarted?: (runId: number, change: ReorganizeChange) => void;
  /** A run the dialog shows reached a final status; once per run */
  onFinished?: (run: ReorganizeRun) => void;
  onClose: () => void;
  /** Once the dialog has closed: where focus goes (left to Radix when not given) */
  onCloseAutoFocus?: (event: Event) => void;
}

// The text of a failed beforeApply or start: a request error's server text, else its own message.
function applyFailure(err: unknown): string {
  if ((err as { response?: unknown } | null)?.response) return serverErrorMessage(err, APPLY_FAILED_MESSAGE);
  return err instanceof Error && err.message ? err.message : APPLY_FAILED_MESSAGE;
}

/** Review a change that moves downloaded files, start it, and follow it to its result. */
function ReorganizeDialog({
  open, token, change, initialRunId = null, beforeApply, onStarted, onFinished, onClose, onCloseAutoFocus,
}: ReorganizeDialogProps) {
  const [runId, setRunId] = useState<number | null>(open ? initialRunId : null);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  // The move button keeps its label while a refused Videos folder name leaves no preview.
  const [labelPreview, setLabelPreview] = useState<ReorganizePreview | null>(null);
  const reported = useRef(new Set<number>());
  // A ref, not state, so a double click cannot run beforeApply twice.
  const applyingRef = useRef(false);

  // Reset while rendering, not in an effect, whenever the dialog opens, closes or is pointed at
  // another run: an effect would let one render (and its requests) use the earlier opening's run.
  const [openedFor, setOpenedFor] = useState({ open, initialRunId });
  if (openedFor.open !== open || openedFor.initialRunId !== initialRunId) {
    setOpenedFor({ open, initialRunId });
    setRunId(open ? initialRunId : null);
    setApplyError(null);
    setRetryError(null);
    setLabelPreview(null);
  }

  const reviewing = open && runId === null;
  const target = useMainFolderTarget(change, open);
  const { preview, current, loading, error: failure, errorStatus } = useReorganizePreview(token, target.change, {
    enabled: reviewing, keepWhileReloading: change?.kind === 'mainFolder',
  });
  target.learn(preview);
  if (preview && preview !== labelPreview) setLabelPreview(preview);
  // While typing has not rested, an answer is about an earlier name: show none. A 400 while the change names a
  // Videos folder of the user's refuses that name: it goes under the field; any other failure above the review.
  const previewError = target.pending ? null : failure;
  const targetError = previewError && target.named && errorStatus === BAD_REQUEST ? previewError : null;
  // The folder the move uses, in the server's spelling once the review answers the name on screen.
  const usedFolder = !target.pending && current && preview?.kind === 'mainFolder' ? preview.mainFolder.target : target.folderName;
  const { start, starting } = useStartReorganize(token);
  const runState = useReorganizeRun(token, open ? runId : null, { refreshWatchRestores: true });
  const { run } = runState;
  const { checkAgain, scanForEdit } = useScanAfterRunCheck(token, run, runState.refetch);

  useEffect(() => {
    if (!run || run.status === 'running' || reported.current.has(run.id)) return;
    reported.current.add(run.id);
    onFinished?.(run);
  }, [run, onFinished]);

  const startingMove = applying || starting;
  // The server starts a main folder move with nothing to move: without a TV shows folder to create, only this stops
  // it. A main folder still named by settings has its switch to do, even with no video to move.
  const nothingToMove = preview?.kind === 'mainFolder' && !preview.change.tvFolder && !preview.needed
    && !mainFolderNamedBySettings(preview.mainFolder);
  // Only a preview of the change on screen may start: a kept one answers an earlier Videos folder name.
  const canApply = Boolean(preview) && current && !loading && !target.pending && !preview?.blocked && !nothingToMove && !startingMove;

  const apply = async () => {
    if (!preview || !canApply || applyingRef.current) return;
    applyingRef.current = true;
    setApplying(true);
    setApplyError(null);
    try {
      if (beforeApply) await beforeApply();
      // The resolved change: the one the review showed.
      const started = await start(preview.change);
      onStarted?.(started.runId, preview.change);
      // A channel with nothing to move: the switch is saved and there is nothing to follow. A main
      // folder move always runs: it may create the TV shows folder, and its result has the steps. A
      // change to a channel's shows always runs too, even when no video can move: the run saves it.
      if (preview.kind === 'channel' && !preview.needed) onClose();
      else setRunId(started.runId);
    } catch (err: unknown) {
      // beforeApply's or the server's text; kept here so reopening the dialog starts clean.
      setApplyError(applyFailure(err));
    } finally {
      applyingRef.current = false;
      setApplying(false);
    }
  };

  const retry = async () => {
    setRetryError(null);
    try {
      setRunId(await runState.retry());
    } catch (err: unknown) {
      setRetryError(err instanceof Error && err.message ? err.message : RETRY_FAILED_MESSAGE);
    }
  };

  const reviewTitle = preview ? dialogTitle(preview) : (change?.kind === 'mainFolder' ? MAIN_FOLDER_TITLE : REVIEW_TITLE);
  const buttonPreview = preview ?? (target.shown ? labelPreview : null);
  // Closing while the move starts would leave it starting with nothing said.
  const closeUnlessStarting = () => {
    if (!startingMove) onClose();
  };

  return (
    <Dialog open={open} onClose={closeUnlessStarting} maxWidth="md" fullWidth onCloseAutoFocus={onCloseAutoFocus}>
      <DialogTitle onClose={closeUnlessStarting}>{reviewing ? reviewTitle : runTitle(run)}</DialogTitle>
      <DialogContent>
        {reviewing ? (
          <div className="flex flex-col gap-3 pt-1">
            {target.shown && (
              <div className="max-w-sm">
                <TextField label="Videos folder name" value={target.value} onChange={(event) => target.setValue(event.target.value)}
                  size="small" fullWidth disabled={startingMove} error={Boolean(targetError)}
                  helperText={targetError ?? `Your videos move into __${usedFolder}.`} />
              </div>
            )}
            {loading && !preview && <LinearProgress />}
            {previewError && !targetError && <Alert severity="error">{previewError}</Alert>}
            {preview?.blocked && <Alert severity="warning">{preview.blocked.message}</Alert>}
            {applyError && <Alert severity="error">{applyError}</Alert>}
            {preview && <ReorganizePreviewBody preview={preview} token={token} />}
          </div>
        ) : (
          <div className="flex flex-col gap-3 pt-1">
            {!run && runState.error && <Alert severity="error">{runState.error}</Alert>}
            {!run && !runState.error && <LinearProgress />}
            {retryError && <Alert severity="error">{retryError}</Alert>}
            {run && (
              <ReorganizeRunBody
                run={run}
                token={token}
                onRetry={() => { void retry(); }}
                retrying={runState.retrying}
                onCheckAgain={() => { void checkAgain(); }}
                scanForEdit={scanForEdit}
              />
            )}
          </div>
        )}
      </DialogContent>
      <DialogActions>
        {reviewing ? (
          <>
            <Button variant="outlined" onClick={closeUnlessStarting} disabled={startingMove}>Cancel</Button>
            {buttonPreview && (
              <Button variant="contained" onClick={() => { void apply(); }} disabled={!canApply} loading={startingMove}>
                {applyLabel(buttonPreview)}
              </Button>
            )}
          </>
        ) : (
          <Button variant="contained" onClick={onClose}>Close</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

export default ReorganizeDialog;
