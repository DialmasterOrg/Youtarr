import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, RefreshCw } from '../../../../lib/icons';
import { Button, CircularProgress, Dialog, DialogActions, DialogTitle } from '../../../ui';
import { cn } from '../../../../lib/cn';
import type { LibraryLayout } from '../../../../types/tvShows';
import { useLibraryCheck } from '../../../../hooks/useLibraryCheck';
import { useScanAfterCheck } from '../../../../hooks/useScanAfterCheck';
import { checkStatus } from '../../../../utils/libraryAttention';
import { useNow } from '../../../Configuration/hooks/useNow';
import { useLibraryPage } from '../../LibraryFoldersContext';
import { CreateFolderError, CreateLibraryFolderResult, MainFolderUse, useCreateLibraryFolder } from '../../hooks/useCreateLibraryFolder';
import { checkStatusText } from '../../mediaServerText';
import { isMainFolderInUse } from '../../tvSetupPaths';
import { AddFolderNameStep, folderNameError } from './AddFolderNameStep';
import { AddFolderServersStep } from './AddFolderServersStep';

export interface AddFolderDialogProps {
  open: boolean;
  initialLayout: LibraryLayout;
  onClose: () => void;
  /** The folder exists: select it */
  onCreated: (name: string) => void;
  /** Open on the media servers step of this TV shows folder, which a main folder move created */
  createdFolder?: string | null;
}

/** Add folder: name and type, then media servers. */
export function AddFolderDialog({ open, initialLayout, onClose, onCreated, createdFolder = null }: AddFolderDialogProps) {
  const page = useLibraryPage();
  const titleId = useId();
  const now = useNow();
  const { creating, createFolder } = useCreateLibraryFolder(page.token);
  const [name, setName] = useState('');
  const [layoutChoice, setLayoutChoice] = useState<LibraryLayout | null>(null);
  const layout = layoutChoice ?? initialLayout;
  const [serverError, setServerError] = useState<string | null>(null);
  // A create the server refused because the main folder is in use (the page's list may say otherwise), with what uses
  // it when the answer said so.
  const [mainFolderRefusal, setMainFolderRefusal] = useState<{ use: MainFolderUse | null } | null>(null);
  const [created, setCreated] = useState<CreateLibraryFolderResult | null>(
    createdFolder ? { name: createdFolder, layout: 'tv', created: true } : null,
  );
  // A TV shows folder over a used main folder starts with the main folder move: the primary button reviews it.
  const moveFirst = layout === 'tv' && (mainFolderRefusal !== null || isMainFolderInUse(page.folders));
  const scopedCheck = useLibraryCheck(page.token, { folders: created ? [created.name] : [], enabled: Boolean(created) && page.servers.length > 0 });
  // Set when the user runs the dialog's own check again, so closing can bring the page's check up to date.
  const rechecked = useRef(false);
  const check: typeof scopedCheck = {
    ...scopedCheck,
    refetch: () => {
      rechecked.current = true;
      return scopedCheck.refetch();
    },
  };
  // The step's own scan requests, kept while the dialog is open.
  const stepCheck = useScanAfterCheck(page.token, check);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const reviewMoveRef = useRef<HTMLButtonElement>(null);
  const serversStepFocus = useRef<(() => void) | null>(null);

  // Reset on close, so reopening never paints the previous step; a typed name survives an initialLayout change while open.
  useEffect(() => {
    if (open) return;
    setName('');
    setLayoutChoice(null);
    setServerError(null);
    setMainFolderRefusal(null);
    setCreated(null);
    rechecked.current = false;
  }, [open]);

  const ruleError = folderNameError(name, page.folders.map((folder) => folder.name));
  const nameError = serverError ?? ruleError;
  const valid = name.trim() !== '' && ruleError === null;
  const close = () => {
    if (creating) return;
    if (rechecked.current) {
      rechecked.current = false;
      void page.check.refetch();
    }
    onClose();
  };
  const clearRefusal = () => { setServerError(null); setMainFolderRefusal(null); };

  const submit = async () => {
    if (!valid) return;
    clearRefusal();
    try {
      const result = await createFolder(name.trim(), layout);
      onCreated(result.name);
      setCreated(result);
    } catch (err: unknown) {
      // The server found the main folder in use where the page's list did not: offer the move instead of an error.
      if (err instanceof CreateFolderError && err.code === 'MAIN_FOLDER_IN_USE') {
        setMainFolderRefusal({ use: err.mainFolder ?? null });
        return;
      }
      setServerError(err instanceof Error && err.message ? err.message : 'Failed to create the folder');
    }
  };

  // The move dialog has no trigger to give focus back to: focus goes back to Review the move while it is shown,
  // else where entering the current step puts it (a finished move removes the button).
  const focusCurrentStep = (event: Event) => {
    event.preventDefault();
    if (serversStepFocus.current) serversStepFocus.current();
    else if (reviewMoveRef.current) reviewMoveRef.current.focus();
    else nameInputRef.current?.focus();
  };

  // The main folder move ends by creating the TV shows folder; once it has (the page selects it), go on as after a
  // create, whatever the status. Left running in the background, it brings the new folders into the page when it ends.
  const reviewMove = () => {
    if (!valid) return;
    page.reviewMainFolderMove(name.trim(), {
      // A refusal's "In use by" counts are stale after any move; Create asks the server again.
      onFinished: clearRefusal,
      onTvFolderCreated: (createdName) => setCreated({ name: createdName, layout: 'tv', created: true }),
      onClosedWhileRunning: close,
      onCloseAutoFocus: focusCurrentStep,
    });
  };

  const status = checkStatus(check, page.configuredServers);
  const stepClass = (active: boolean) => cn('flex items-center gap-1.5 text-[13px]', active && 'font-semibold');
  const circle = (step: number, done: boolean, active: boolean) => (
    <span className={cn('inline-flex h-5 w-5 items-center justify-center rounded-full border text-xs',
      done ? 'border-primary bg-primary text-primary-foreground' : active ? 'border-primary' : 'border-border')}>
      {done ? <Check size={12} aria-hidden="true" /> : step}
    </span>
  );
  const full = page.phone ? 'min-h-[44px] w-full' : undefined;

  return (
    <Dialog open={open} onClose={close} maxWidth="md" fullWidth fullScreen={page.phone} aria-labelledby={titleId}>
      <DialogTitle id={titleId} onClose={close}>Add folder</DialogTitle>
      <ol className="flex items-center gap-3 border-b border-border px-5 py-2.5">
        <li aria-current={created ? undefined : 'step'} className={stepClass(!created)}>{circle(1, Boolean(created), !created)}Name and type</li>
        <li aria-hidden="true" className="h-px flex-1 bg-border" />
        <li aria-current={created ? 'step' : undefined} className={stepClass(Boolean(created))}>{circle(2, false, Boolean(created))}Media servers</li>
      </ol>
      {created ? (
        <AddFolderServersStep name={created.name} layout={created.layout} check={check} stepCheck={stepCheck}
          entryFocusRef={serversStepFocus} onClose={close} />
      ) : (
        <AddFolderNameStep name={name} layout={layout} error={nameError} moveFirst={moveFirst} mainFolder={mainFolderRefusal?.use ?? null}
          inputRef={nameInputRef}
          onNameChange={(next) => { setName(next); setServerError(null); }}
          onLayoutChange={(next) => { setLayoutChoice(next); setServerError(null); }} />
      )}
      <DialogActions className={cn('border-t border-border px-5 py-3', page.phone && 'flex-col gap-2')}>
        {created ? (
          <>
            {page.servers.length > 0 && (
              <>
                <Button variant="outlined" disabled={check.loading} onClick={() => { void stepCheck.checkFromStep(); }} className={full}
                  startIcon={check.loading ? <CircularProgress size={14} /> : <RefreshCw size={14} />}>
                  {check.loading ? 'Checking...' : 'Check now'}
                </Button>
                <span className={cn('text-xs text-muted-foreground', page.phone && 'text-center')}>
                  {checkStatusText(status, page.servers, now, page.timeZone)}
                </span>
              </>
            )}
            {!page.phone && <span className="flex-1" />}
            {page.phone ? (
              <>
                <Button variant="contained" onClick={close} className={full}>Done</Button>
                <Button variant="text" onClick={close} className={full}>Finish later</Button>
              </>
            ) : (
              <>
                <Button variant="text" onClick={close}>Finish later</Button>
                <Button variant="contained" onClick={close}>Done</Button>
              </>
            )}
          </>
        ) : (
          <div className={cn('flex gap-2', page.phone && 'w-full flex-col-reverse')}>
            <Button variant="text" onClick={close} disabled={creating} className={full}>Cancel</Button>
            {moveFirst ? (
              <Button ref={reviewMoveRef} variant="contained" disabled={!valid} onClick={reviewMove} className={full}>Review the move</Button>
            ) : (
              <Button variant="contained" disabled={!valid || creating} onClick={() => { void submit(); }} className={full}
                startIcon={creating ? <CircularProgress size={14} /> : undefined}>
                Create __{name.trim() || 'Name'}
              </Button>
            )}
          </div>
        )}
      </DialogActions>
    </Dialog>
  );
}
