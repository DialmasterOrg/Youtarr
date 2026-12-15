import React, { useEffect, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '../../ui';
import { useLibraryCheck } from '../../../hooks/useLibraryCheck';
import { useScanAfterCheck } from '../../../hooks/useScanAfterCheck';
import { plexMappingChoice, reportFor, timeAgo } from '../../../utils/libraryAttention';
import { folderKey } from '../../../utils/libraryLayouts';
import { describeRequestError } from '../../../utils/requestError';
import { LibraryCheckNotes, YOUR_STEP_LINE } from '../../shared/LibraryCheck/LibraryCheckNotes';
import { SetupRows } from '../../shared/LibraryCheck/SetupRows';
import { SETUP_SERVER_NAMES, SetupServer, folderServerPath } from '../../shared/LibraryCheck/libraryTypes';
import { scanHintLine } from '../../shared/LibraryCheck/scanText';

const GENERIC_SERVERS: SetupServer[] = ['plex', 'jellyfin', 'emby', 'kodi'];
const NO_SERVER_LINE = "No media server is connected to Youtarr, so these steps can't be checked.";
const PATH_INSIDE_YOUTARR_NOTE = 'This is the path inside Youtarr. The path on your media server may be different.';
const BOX_CLASS = 'flex flex-col gap-2 rounded-[var(--radius-ui)] bg-muted p-3';
const MAPPING_FAILED_PREFIX = 'Youtarr could not set which Plex library refreshes after downloads here:';
const MAPPING_FAILED_FALLBACK = 'the request failed';

function folderLabel(name: string): string {
  return name ? `__${name}` : 'the main folder';
}

/** The setup steps for every server, for when the check can't say what is missing. */
export function GenericLibrarySteps({ folder, folderPath }: { folder: string; folderPath: string | null }) {
  return (
    <Box className="flex flex-col gap-3">
      <Typography variant="body2" className="font-medium">{YOUR_STEP_LINE}</Typography>
      {GENERIC_SERVERS.map((server) => (
        <React.Fragment key={server}>
          <SetupRows
            server={server}
            layout="tv"
            path={folderPath ? { text: folderPath, copyable: true } : folderServerPath(folder, null, SETUP_SERVER_NAMES[server])}
          />
          {server !== 'kodi' && <Typography variant="caption" color="text.secondary">{scanHintLine(server)}</Typography>}
        </React.Fragment>
      ))}
      {folderPath && <Typography variant="caption" color="text.secondary">{PATH_INSIDE_YOUTARR_NOTE}</Typography>}
    </Box>
  );
}

export interface ChannelTvMediaServersProps {
  token: string | null;
  /** The TV shows folder the channel's show lives in */
  folder: string;
  /** The folder's path inside Youtarr, shown when no server can say where it sees it */
  folderPath: string | null;
}

/**
 * The library check for a TV channel's folder. When exactly one Plex TV
 * library holds a TV shows folder that has no refresh mapping yet, the mapping
 * is added right away.
 */
function ChannelTvMediaServers({ token, folder, folderPath }: ChannelTvMediaServersProps) {
  const check = useLibraryCheck(token, { folders: [folder] });
  const { data, loading, error, lastCheckedAt, refetch, applyPlexMapping } = check;
  const { checkFromStep, scanFor } = useScanAfterCheck(token, check);
  // Keyed by folder, so a channel moved to another folder never shows the old library name
  const [mapped, setMapped] = useState<{ folder: string; name: string | null } | null>(null);
  const mappedName = mapped && folderKey(mapped.folder) === folderKey(folder) ? mapped.name : null;
  const [mappingFailure, setMappingFailure] = useState<{ folder: string; message: string } | null>(null);
  const attempted = useRef<string | null>(null);
  const report = reportFor(data, folder);
  const plex = report?.servers.find((server) => server.serverType === 'plex');
  const suggestion = plex?.plexMapping?.suggestedLibraryId ?? null;
  const needsMapping = Boolean(report?.name && suggestion && plexMappingChoice(plex?.plexMapping) === 'none');
  // Shown while the mapping is still missing; the issue's Refresh this library button is the retry.
  const failureMessage = mappingFailure && needsMapping && folderKey(mappingFailure.folder) === folderKey(folder) ? mappingFailure.message : null;

  useEffect(() => {
    if (!needsMapping || !report || !suggestion) return;
    const key = `${folderKey(report.name)}:${suggestion}`;
    if (attempted.current === key) return;
    attempted.current = key;
    const libraryName = plex?.libraries.find((library) => library.id === suggestion)?.name ?? null;
    applyPlexMapping(report.name, suggestion).then(() => setMapped({ folder: report.name, name: libraryName })).catch((err: unknown) => {
      console.error('Failed to apply the Plex library suggestion:', describeRequestError(err));
      setMappingFailure({ folder: report.name, message: err instanceof Error && err.message ? err.message : MAPPING_FAILED_FALLBACK });
    });
  }, [needsMapping, report, suggestion, plex, applyPlexMapping]);

  if (!data) {
    if (error) {
      return (
        <Box className={BOX_CLASS}>
          <Box className="flex flex-wrap items-center gap-2">
            <Typography variant="body2" color="error">{`Couldn't check your media servers: ${error}`}</Typography>
            <Button size="small" variant="outlined" loading={loading} onClick={() => { void refetch(); }}>
              Try again
            </Button>
          </Box>
          <GenericLibrarySteps folder={folder} folderPath={folderPath} />
        </Box>
      );
    }
    return loading ? (
      <Box className="flex items-center gap-2 text-sm text-muted-foreground">
        <CircularProgress size={16} />
        <span>Checking your media servers...</span>
      </Box>
    ) : null;
  }
  if (data.servers.length === 0) {
    return (
      <Box className={BOX_CLASS}>
        <Typography variant="body2">{NO_SERVER_LINE}</Typography>
        <GenericLibrarySteps folder={folder} folderPath={folderPath} />
      </Box>
    );
  }
  if (!report) {
    return (
      <Box className={BOX_CLASS}>
        <GenericLibrarySteps folder={folder} folderPath={folderPath} />
      </Box>
    );
  }

  return (
    <Box className={BOX_CLASS}>
      <Box className="flex flex-wrap items-center justify-between gap-2">
        <Typography variant="body2" className="font-semibold">
          Media servers
        </Typography>
        <Box className="flex items-center gap-2">
          {lastCheckedAt !== null && (
            <Typography variant="caption" color="text.secondary">
              {`Checked ${timeAgo(lastCheckedAt, Date.now(), null)}`}
            </Typography>
          )}
          <Button size="small" variant="text" loading={loading} onClick={() => { void checkFromStep(); }}>
            Check again
          </Button>
        </Box>
      </Box>
      <LibraryCheckNotes folder={report} servers={data.servers} onApplyPlexMapping={applyPlexMapping} scanHint scanFor={scanFor} />
      {mappedName && (
        <Typography variant="caption" color="text.secondary">
          {`Youtarr set new episodes in ${folderLabel(report.name)} to refresh the Plex library ${mappedName}.`}
        </Typography>
      )}
      {failureMessage && (
        <Typography variant="caption" color="error" role="alert">{`${MAPPING_FAILED_PREFIX} ${failureMessage}`}</Typography>
      )}
      {error && <Typography variant="caption" color="error">{`Couldn't check your media servers: ${error}`}</Typography>}
    </Box>
  );
}

export default ChannelTvMediaServers;
