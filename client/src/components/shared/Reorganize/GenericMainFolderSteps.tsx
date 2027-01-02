import React from 'react';
import { Typography } from '../../ui';
import { useConfig } from '../../../hooks/useConfig';
import { useLibraryFolders } from '../../../hooks/useLibraryFolders';
import { SetupRows } from '../LibraryCheck/SetupRows';
import { SetupServer, ownFolderPath } from '../LibraryCheck/libraryTypes';
import { OwnPathsEditStep } from './CopyPathButton';
import { videosFoldersOf } from './mainFolderSteps';
import { GENERIC_SCAN_STEP, OWN_PATH_CAVEAT, RUN_STEPS_HEADING } from './reorganizeText';

const GENERIC_SERVERS: SetupServer[] = ['plex', 'jellyfin', 'emby', 'kodi'];
const STEP_BOX = 'flex flex-col gap-2 rounded-[var(--radius-ui)] bg-muted p-3';

/** With no media server to ask, before the move or now: the same steps on Youtarr's own paths. */
export function GenericMainFolderSteps({ token, target, tvFolder, children }: {
  token: string | null; target: string; tvFolder: string;
  /** Under the steps: the result's Check again after a failed check */
  children?: React.ReactNode;
}) {
  const { config } = useConfig(token);
  const { folders } = useLibraryFolders(token);
  const ownBase = config.youtubeOutputDirectory || '';
  return (
    <section className={STEP_BOX}>
      <Typography variant="body2" component="h3" className="font-semibold">{RUN_STEPS_HEADING}</Typography>
      <OwnPathsEditStep ownBase={ownBase} folders={videosFoldersOf(target, folders)} />
      <Typography variant="body2">{GENERIC_SCAN_STEP}</Typography>
      {GENERIC_SERVERS.map((server) => (
        <SetupRows key={server} server={server} layout="tv" path={ownFolderPath(tvFolder, ownBase, server)} />
      ))}
      {ownBase && <Typography variant="caption" color="text.secondary">{OWN_PATH_CAVEAT}</Typography>}
      {children}
    </section>
  );
}
