import React, { useState } from 'react';
import { Box, Button, Typography } from '../../ui';
import { CheckCircle, Info, Warning, XCircle } from '../../../lib/icons';
import {
  LibraryCheckFolder, LibraryCheckServer, LibraryCheckServerReport, LibraryScanAnswer, MediaServerType,
} from '../../../types/libraryCheck';
import { SERVER_NAMES, ownLibraryHidden } from '../../../utils/libraryAttention';
import { issueHint } from './issueHints';
import { scanAnswerLine, scanHintLine } from './scanText';
import { SetupRows } from './SetupRows';
import { folderServerPath } from './libraryTypes';

const MAPPING_ISSUE = 'plexMappingMissing';
const MAPPING_FAILED_MESSAGE = 'Could not save the Plex library mapping.';
const UNLISTED_CODES = new Set(['noLibrary', 'unreachable']);
export const YOUR_STEP_LINE = 'Your step: Youtarr does not create media server libraries.';

function folderLabel(name: string): string {
  return name ? `__${name}` : 'the main folder';
}

// A folder whose own library a root library hides reads as one with issues, as on the Library folders page.
function shownStatus(report: LibraryCheckServerReport): LibraryCheckServerReport['status'] {
  return ownLibraryHidden(report) ? 'warning' : report.status;
}

function summaryOf(report: LibraryCheckServerReport, layout: LibraryCheckFolder['layout'], error: string | null | undefined): string {
  if (report.status === 'unreachable') return error ? `couldn't be checked: ${error}` : "couldn't be checked";
  if (shownStatus(report) === 'missing') return layout === 'tv' ? 'no TV library holds this folder' : 'not in a library';
  const names = [...new Set(report.libraries.filter((library) => library.relation !== 'inside').map((library) => library.name))];
  return names.join(', ');
}

function StatusIcon({ status }: { status: LibraryCheckServerReport['status'] }) {
  const className = 'mt-0.5 h-4 w-4 shrink-0';
  if (status === 'ok') return <CheckCircle aria-hidden className={`${className} text-success`} />;
  if (status === 'unreachable') return <XCircle aria-hidden className={`${className} text-destructive`} />;
  if (status === 'missing') return <Info aria-hidden className={`${className} text-muted-foreground`} />;
  return <Warning aria-hidden className={`${className} text-warning`} />;
}

export interface LibraryCheckNotesProps {
  folder: LibraryCheckFolder;
  servers: LibraryCheckServer[];
  /** Offer to map a TV folder to the Plex library that holds it, so new episodes refresh it */
  onApplyPlexMapping?: (folder: string, libraryId: string) => Promise<void>;
  /** End each library setup with the server's scan menu */
  scanHint?: boolean;
  /** Youtarr's scan request for the folder on a server after a step's check, shown under that server */
  scanFor?: (folder: string, serverType: MediaServerType) => LibraryScanAnswer | null;
}

/** What each media server's libraries do with one library folder, and what to set up where a TV shows folder has no library. */
export function LibraryCheckNotes({ folder, servers, onApplyPlexMapping, scanHint = false, scanFor }: LibraryCheckNotesProps) {
  const [mapping, setMapping] = useState(false);
  const [mappingError, setMappingError] = useState<string | null>(null);
  const serverOf = (serverType: MediaServerType) => servers.find((server) => server.serverType === serverType);
  const nameOf = (serverType: MediaServerType) => serverOf(serverType)?.name ?? SERVER_NAMES[serverType];
  const reports = folder.servers;
  if (reports.length === 0) return null;
  const needsSetup = (report: LibraryCheckServerReport) => shownStatus(report) === 'missing' && folder.layout === 'tv';

  const mapFolder = async (libraryId: string) => {
    if (!onApplyPlexMapping) return;
    setMapping(true);
    setMappingError(null);
    try {
      await onApplyPlexMapping(folder.name, libraryId);
    } catch (err: unknown) {
      setMappingError(err instanceof Error && err.message ? err.message : MAPPING_FAILED_MESSAGE);
    } finally {
      setMapping(false);
    }
  };

  return (
    <Box className="flex flex-col gap-1.5">
      {reports.some(needsSetup) && (
        <Typography variant="body2" className="font-medium">{YOUR_STEP_LINE}</Typography>
      )}
      <Box component="ul" aria-label={`Media server libraries for ${folderLabel(folder.name)}`} className="m-0 flex list-none flex-col gap-1.5 p-0">
        {reports.map((report) => {
          const serverName = nameOf(report.serverType);
          const scan = scanFor?.(folder.name, report.serverType) ?? null;
          return (
            <li key={report.serverType} className="flex gap-2">
              <StatusIcon status={shownStatus(report)} />
              <Box className="min-w-0 flex-1">
                <Typography variant="body2" className="break-words">
                  <span className="font-medium">{serverName}:</span> {summaryOf(report, folder.layout, serverOf(report.serverType)?.error)}
                </Typography>
                {/* The summary line already says why a server couldn't be checked. */}
                {report.issues.filter((issue) => !UNLISTED_CODES.has(issue.code)).map((issue, index) => {
                  const libraryName = report.libraries.find((library) => library.id === issue.libraryId)?.name
                    ?? `library ${issue.libraryId ?? ''}`.trim();
                  const hint = issueHint(issue.code, serverName, libraryName, folder.layout);
                  return (
                    <Box key={`${issue.code}-${issue.libraryId ?? index}`} className="flex flex-col gap-0.5">
                      <Box className="flex flex-wrap items-center gap-2">
                        <Typography variant="caption" color="text.secondary" className="break-words">{issue.message}</Typography>
                        {issue.code === MAPPING_ISSUE && issue.libraryId && onApplyPlexMapping && (
                          <Button size="small" variant="outlined" loading={mapping} onClick={() => { void mapFolder(issue.libraryId as string); }}>
                            Refresh this library
                          </Button>
                        )}
                      </Box>
                      {hint && <Typography variant="caption" color="text.secondary" className="break-words">{hint}</Typography>}
                    </Box>
                  );
                })}
                {needsSetup(report) && (
                  <Box className="mt-1 flex flex-col gap-1.5">
                    <Typography variant="caption" color="text.secondary" className="block">
                      {`Until this library exists, episodes download but do not appear in ${serverName}.`}
                    </Typography>
                    <SetupRows
                      server={report.serverType}
                      layout="tv"
                      path={folderServerPath(folder.name, serverOf(report.serverType)?.downloadsPath, serverName)}
                    />
                    {scanHint && !scan && (
                      <Typography variant="caption" color="text.secondary" className="block">{scanHintLine(report.serverType)}</Typography>
                    )}
                  </Box>
                )}
                {scan && <Typography variant="caption" color="text.secondary" className="block">{scanAnswerLine(scan)}</Typography>}
                {report.serverType === 'plex' && mappingError && (
                  <Typography variant="caption" color="error" className="block">{mappingError}</Typography>
                )}
              </Box>
            </li>
          );
        })}
      </Box>
    </Box>
  );
}

export default LibraryCheckNotes;
