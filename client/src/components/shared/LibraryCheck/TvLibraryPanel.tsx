import React, { useState } from 'react';
import { RefreshCw, Warning } from '../../../lib/icons';
import { Button, CircularProgress } from '../../ui';
import { cn } from '../../../lib/cn';
import type { LibraryCheckIssue, LibraryCheckServerReport, LibraryScanAnswer } from '../../../types/libraryCheck';
import { ServerRef, holdingLibraries, listedIssues } from '../../../utils/libraryAttention';
import { issueHint } from './issueHints';
import { folderServerPath, libraryTypeLabel } from './libraryTypes';
import { YOUR_STEP_LINE } from './LibraryCheckNotes';
import { scanAnswerLine, scanHintLine } from './scanText';
import { SetupRows } from './SetupRows';
import { tvLibraryFound, tvLibraryState } from './stepState';
import { MAPPING_FAILED_PREFIX, PlexMappingNote } from './usePlexMappingSuggestion';

const MAPPING_ISSUE = 'plexMappingMissing';
const MAPPING_FAILED_MESSAGE = 'Could not save the Plex library mapping.';

export interface TvLibraryPanelProps {
  /** The TV shows folder, without __ */
  folder: string;
  server: ServerRef;
  /** Where the server sees the downloads folder; null when unknown */
  downloadsPath: string | null;
  /** The server's part of the check for the folder; null when it has none */
  report: LibraryCheckServerReport | null;
  /** The check is running or not asked yet (a report already in keeps showing) */
  checking: boolean;
  /** Why the server could not be reached */
  serverError?: string | null;
  /** Why the whole check failed */
  checkError?: string | null;
  /** Youtarr's scan request after a check found the library */
  scan: LibraryScanAnswer | null;
  /** Plex: what the automatic mapping did */
  mapping?: PlexMappingNote;
  /** Writes the Plex mapping the issue asks for (Refresh this library) */
  onApplyPlexMapping?: (folder: string, libraryId: string) => Promise<void>;
  /** The move result: keep the settings rows once the library is found (Add folder hides them then) */
  keepSetupRows?: boolean;
  /** Add folder: lead the setup with its step line, end it with the scan hint and a check of its own */
  yourStep?: boolean;
  scanHint?: boolean;
  onCheckAgain?: () => void;
  /** The fix shown under an issue (Add folder's overlap fix) */
  issueFix?: (issue: LibraryCheckIssue) => React.ReactNode;
  onCopied?: (ok: boolean) => void;
  phone?: boolean;
}

/**
 * What one media server needs for a new TV shows folder, from the folder's library check: the library that shows it,
 * else every setting of the library to add; the server's notes on it and Youtarr's scan request. The Add folder
 * dialog's media server step and the main folder move's result both show this.
 */
export function TvLibraryPanel({
  folder, server, downloadsPath, report, checking, serverError = null, checkError = null, scan, mapping, onApplyPlexMapping,
  keepSetupRows = false, yourStep = false, scanHint = false, onCheckAgain, issueFix, onCopied, phone = false,
}: TvLibraryPanelProps) {
  const [mappingBusy, setMappingBusy] = useState(false);
  const [mappingButtonError, setMappingButtonError] = useState<string | null>(null);
  const state = tvLibraryState(report, checking);
  const issues = report ? listedIssues(report) : [];
  const found = report !== null && tvLibraryFound(report);
  // The library that shows the folder: its own TV library, while the server shows it (never one a root library hides).
  const holder = report && (report.status === 'ok' || report.status === 'warning')
    ? holdingLibraries(report).find((library) => library.relation === 'exact' && library.type === 'tv') ?? null
    : null;
  // A page that knows it is on a phone says so; the move result goes by the same breakpoint in CSS.
  const fullWidth = phone ? 'min-h-[44px] w-full' : 'h-[30px] max-md:h-auto max-md:min-h-[44px] max-md:w-full';

  if (state === null) {
    return <p className="flex items-center gap-1.5 text-[13px]"><CircularProgress size={14} />{`Checking ${server.name}...`}</p>;
  }

  const mapFolder = async (libraryId: string) => {
    if (!onApplyPlexMapping) return;
    setMappingBusy(true);
    setMappingButtonError(null);
    try {
      await onApplyPlexMapping(folder, libraryId);
    } catch (err: unknown) {
      setMappingButtonError(err instanceof Error && err.message ? err.message : MAPPING_FAILED_MESSAGE);
    } finally {
      setMappingBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-2 text-[13px]">
      {state.state === 'unknown' && (checkError
        ? <p className="text-destructive">{`Couldn't check your media servers: ${checkError}`}</p>
        : <p><span className="font-medium">{`${server.name}:`}</span>{` couldn't be checked${serverError ? `: ${serverError}` : ''}`}</p>)}
      {holder && (
        <p>{`Already shown by ${holder.name} (${libraryTypeLabel(server.serverType, holder.type)})`}</p>
      )}
      {issues.map((issue, index) => {
        const libraryName = report?.libraries.find((library) => library.id === issue.libraryId)?.name ?? `library ${issue.libraryId ?? ''}`.trim();
        const hint = issueHint(issue.code, server.name, libraryName, 'tv');
        return (
          <div key={`${issue.code}-${issue.libraryId ?? index}`} className="flex items-start gap-2">
            <Warning size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-warning" />
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <p>{issue.message}</p>
              {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
              {issue.code === MAPPING_ISSUE && issue.libraryId && onApplyPlexMapping && (
                <Button variant="outlined" size="sm" disabled={mappingBusy} className={cn('mt-1', fullWidth)}
                  startIcon={mappingBusy ? <CircularProgress size={14} /> : undefined}
                  onClick={() => { void mapFolder(issue.libraryId as string); }}>
                  Refresh this library
                </Button>
              )}
              {issueFix && <div className="mt-1.5">{issueFix(issue)}</div>}
            </div>
          </div>
        );
      })}
      {(!found || keepSetupRows) && (
        <div className="flex flex-col gap-1.5 rounded-ui border border-border bg-card px-2.5 py-2">
          {yourStep && !found && <p className="font-semibold">{YOUR_STEP_LINE}</p>}
          <SetupRows server={server.serverType} layout="tv" path={folderServerPath(folder, downloadsPath, server.name)} onCopied={onCopied} />
          {!found && <p className="text-[12.5px]">{`Until this library exists, episodes download but do not appear in ${server.name}.`}</p>}
          {scanHint && !scan && !found && <p className="text-[12.5px] text-muted-foreground">{scanHintLine(server.serverType)}</p>}
          {onCheckAgain && state.state === 'todo' && (
            <div className="pt-0.5">
              <Button variant="outlined" size="sm" disabled={checking} onClick={onCheckAgain} className={fullWidth}
                startIcon={checking ? <CircularProgress size={14} /> : <RefreshCw size={14} />}>
                I added it, check again
              </Button>
            </div>
          )}
        </div>
      )}
      {scan && <p className="text-[12.5px] text-muted-foreground">{scanAnswerLine(scan)}</p>}
      {mappingButtonError && <p className="text-xs text-destructive">{mappingButtonError}</p>}
      {mapping?.mappedTo && <p className="text-success">{`Youtarr set new episodes in __${folder} to refresh the Plex library ${mapping.mappedTo}.`}</p>}
      {mapping?.error && <p role="alert" className="text-destructive">{`${MAPPING_FAILED_PREFIX} ${mapping.error}`}</p>}
    </div>
  );
}
